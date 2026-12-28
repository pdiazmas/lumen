import {
  containsWord,
  LumenError,
  type LumenTag,
  type Post,
  type PostCreate,
  type PostPage,
  type PostUpdate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq, inArray, isNull, not, or, sql, type SQL } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext, SocialTx } from './context';
import { countComments, countPerPost } from './counts';
import { toMedia, type MediaService } from './media';
import { newestFirst, PAGE_SIZE, pageOf } from './pagination';
import { readableComments, noneOf } from './queries';
import type { SafetyService } from './safety';
import { ads, likes, media, mentions, postCollaborators, posts, reposts, saves } from './schema';
import type { Tagging } from './tagging';
import { isShelved, PUBLISHED, type PostRow, type Visibility } from './visibility';

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Publicaciones y carruseles (SOC-04): crear, editar, reordenar y borrar. */
export class PostService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly media: MediaService,
    private readonly tagging: Tagging,
    private readonly safety: SafetyService,
  ) {}

  /** `lumenTag` llega ya resuelto por quien compone los pilares: Social no conoce los demás. */
  async create(
    authorId: string,
    input: PostCreate,
    lumenTag: LumenTag | null = null,
  ): Promise<Post> {
    const published = await this.media.publishedIn(authorId, input.mediaIds);
    if (published) return this.get(authorId, published);
    await this.ctx.identity.assertModeOn(authorId);
    const items = await this.media.unused(authorId, input.mediaIds);
    const post = {
      id: uuidv7(),
      authorId,
      caption: input.caption,
      location: input.location,
      hideLikes: input.hideLikes,
      aiGenerated: input.aiGenerated,
      reel: items.length === 1 && items[0]!.kind === 'video',
      music: input.music,
      lumenTag,
      createdAt: this.ctx.clock.now(),
    };
    const tags = await this.tagging.captionTags(authorId, input.caption);
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(posts).values(post);
      await this.media.claim(tx, authorId, input.mediaIds, { postId: post.id });
      await this.describe(tx, input);
      await this.tagging.tagPost(tx, post, tags);
    });
    return this.get(authorId, post.id);
  }

  /** Editar tras publicar, incluido el orden del carrusel (con las mismas fotos). */
  async update(authorId: string, postId: string, input: PostUpdate): Promise<Post> {
    const post = await this.visibility.ownPost(authorId, postId);
    if (post.removedAt) throw new LumenError('CONFLICT');
    const current = await this.mediaIds(postId);
    if (!sameSet(current, input.mediaIds)) throw new LumenError('VALIDATION_FAILED');
    const tags = await this.tagging.captionTags(authorId, input.caption);
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .update(posts)
        .set({
          caption: input.caption,
          location: input.location,
          hideLikes: input.hideLikes,
          music: input.music,
        })
        .where(eq(posts.id, postId));
      await this.placeMedia(tx, postId, input.mediaIds);
      await this.describe(tx, input);
      await this.tagging.tagPost(tx, post, tags);
    });
    return this.get(authorId, postId);
  }

  async remove(authorId: string, postId: string): Promise<void> {
    await this.visibility.ownPost(authorId, postId);
    const rows = await this.ctx.db.select().from(media).where(eq(media.postId, postId));
    await this.ctx.db.transaction(async (tx) => {
      // Bloqueado: un anuncio que se cree a la vez espera y ya no encuentra el reel.
      await tx.select({ id: posts.id }).from(posts).where(eq(posts.id, postId)).for('update');
      // Sin reel el anuncio ya no sale: consta como quitado, porque quien lo abrió aún puede comprar.
      await tx
        .update(ads)
        .set({ removedAt: this.ctx.clock.now() })
        .where(and(eq(ads.postId, postId), isNull(ads.removedAt)));
      await tx.delete(posts).where(eq(posts.id, postId));
    });
    await this.media.discard(rows);
  }

  async get(viewerId: string, postId: string): Promise<Post> {
    const [post] = await this.hydrate(viewerId, [await this.visibility.post(viewerId, postId)]);
    if (!post) throw new LumenError('NOT_FOUND');
    return post;
  }

  /** Archivar o volver a mostrar (SOC-33). */
  async setArchived(authorId: string, postId: string, archived: boolean): Promise<Post> {
    const post = await this.visibility.ownPost(authorId, postId);
    if (post.removedAt) throw new LumenError('CONFLICT');
    await this.ctx.db.update(posts).set({ archived }).where(eq(posts.id, postId));
    return this.get(authorId, postId);
  }

  /** Archivo propio: lo archivado y lo retirado, de lo más reciente a lo más antiguo. */
  async archive(authorId: string, cursor?: string): Promise<PostPage> {
    return this.page(authorId, and(eq(posts.authorId, authorId), not(PUBLISHED)), cursor);
  }

  /** Cuadrícula del perfil: no se ve si la cuenta es privada y no la sigues. */
  async byAuthor(
    viewerId: string,
    authorId: string,
    cursor?: string,
    reelsOnly = false,
  ): Promise<PostPage> {
    if (!(await this.visibility.canSee(viewerId, authorId))) throw new LumenError('FORBIDDEN');
    // Una coautoría sale en este perfil solo si quien mira también puede ver a su autora.
    const scope = and(
      this.profileScope(authorId),
      await this.visibility.postFilter(viewerId),
      reelsOnly ? eq(posts.reel, true) : undefined,
    );
    return this.page(viewerId, scope, cursor);
  }

  /** Pestaña «Etiquetas»: publicaciones visibles que mencionan a la cuenta en el pie de foto. */
  async tagged(viewerId: string, accountId: string, cursor?: string): Promise<PostPage> {
    if (!(await this.visibility.canSee(viewerId, accountId))) throw new LumenError('FORBIDDEN');
    const [restricted, { hiddenWords }] = await Promise.all([
      this.safety.restrictedIds(accountId),
      this.safety.settings(accountId),
    ]);
    const mentioning = this.ctx.db
      .select({ id: mentions.postId })
      .from(mentions)
      .where(
        and(
          eq(mentions.accountId, accountId),
          isNull(mentions.commentId),
          eq(mentions.untagged, false),
          noneOf(mentions.actorId, restricted),
        ),
      );
    // Como lista ya resuelta: si no, recorre las publicaciones por fecha buscando las que mencionan.
    const named = sql`${posts.id} = any(array(${mentioning}))`;
    const scope = and(named, await this.visibility.postFilter(viewerId));
    const page = await this.page(viewerId, scope, cursor);
    // Las palabras que la dueña del perfil no quiere leer tampoco se enseñan en él.
    return {
      ...page,
      posts: page.posts.filter((post) => !containsWord(post.caption, hiddenWords)),
    };
  }

  /** Quitarse de una publicación ajena. La marca queda: editar el pie no vuelve a etiquetarla. */
  async untag(accountId: string, postId: string): Promise<void> {
    await this.ctx.db
      .update(mentions)
      .set({ untagged: true })
      .where(
        and(
          eq(mentions.postId, postId),
          eq(mentions.accountId, accountId),
          isNull(mentions.commentId),
        ),
      );
  }

  /** Las del perfil: las propias, y las coautorías solo si quien mira puede verlas. */
  async count(viewerId: string, authorId: string): Promise<number> {
    const seen = or(eq(posts.authorId, authorId), await this.visibility.postFilter(viewerId));
    return this.ctx.db.$count(posts, and(this.profileScope(authorId), seen));
  }

  /** Completa las filas con autor, fotos, recuentos y lo que ha hecho quien mira. */
  async hydrate(viewerId: string, rows: PostRow[]): Promise<Post[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const collaborators = await this.ctx.db
      .select({ postId: postCollaborators.postId, accountId: postCollaborators.accountId })
      .from(postCollaborators)
      .where(and(inArray(postCollaborators.postId, ids), eq(postCollaborators.status, 'aceptada')));
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const people = [
      ...rows.map((r) => r.authorId),
      ...collaborators.map((c) => c.accountId).filter((id) => !unseen.includes(id)),
    ];
    const [profiles, photos, likeCounts, commentCounts, liked, saved, reposted, safety] =
      await Promise.all([
        socialCards(this.ctx, [...new Set(people)], viewerId),
        this.ctx.db
          .select()
          .from(media)
          .where(inArray(media.postId, ids))
          .orderBy(asc(media.position)),
        countPerPost(this.ctx.db, 'likes', ids),
        countComments(this.ctx.db, ids, readableComments(this.ctx.db, viewerId, unseen)),
        this.mine(likes, likes.postId, likes.accountId, viewerId, ids),
        this.mine(saves, saves.postId, saves.accountId, viewerId, ids),
        this.mine(reposts, reposts.postId, reposts.accountId, viewerId, ids),
        this.safety.settings(viewerId),
      ]);
    const byAuthor = new Map(profiles.map((a) => [a.accountId, a]));
    return rows.flatMap((row) => {
      const author = byAuthor.get(row.authorId);
      if (!author) return [];
      const own = row.authorId === viewerId;
      const likesHidden = !own && (row.hideLikes || safety.hideLikeCounts);
      return [
        {
          id: row.id,
          author,
          collaborators: collaborators.flatMap((c) =>
            c.postId === row.id ? (byAuthor.get(c.accountId) ?? []) : [],
          ),
          media: photos.filter((p) => p.postId === row.id).map(toMedia),
          caption: row.caption,
          location: row.location,
          aiGenerated: row.aiGenerated,
          hideLikes: row.hideLikes,
          reel: row.reel,
          music: row.music,
          lumenTag: row.lumenTag,
          createdAt: row.createdAt.toISOString(),
          likes: likesHidden ? null : (likeCounts.get(row.id) ?? 0),
          comments: commentCounts.get(row.id) ?? 0,
          liked: liked.has(row.id),
          saved: saved.has(row.id),
          reposted: reposted.has(row.id),
          archived: isShelved(row),
          ...(own && row.removedAt ? { removed: true as const } : {}),
          own,
        },
      ];
    });
  }

  /** El local etiquetado se llama ahora de otra forma. */
  async renameTag({ label, ...ref }: LumenTag): Promise<void> {
    await this.ctx.db
      .update(posts)
      .set({ lumenTag: { ...ref, label } })
      .where(sql`${posts.lumenTag} @> ${JSON.stringify(ref)}::jsonb`);
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(posts).where(eq(posts.authorId, accountId));
    await this.media.removeOwnedBy(accountId);
  }

  /** Lo que sale en un perfil: lo propio y donde es coautora, sin lo archivado. */
  private profileScope(accountId: string): SQL {
    const collaborating = this.ctx.db
      .select({ id: postCollaborators.postId })
      .from(postCollaborators)
      .where(
        and(eq(postCollaborators.accountId, accountId), eq(postCollaborators.status, 'aceptada')),
      );
    const own = this.ctx.db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.authorId, accountId));
    // Una unión, y no un «o», para que Postgres use el índice de cada tabla.
    return and(PUBLISHED, inArray(posts.id, own.unionAll(collaborating)))!;
  }

  private async page(viewerId: string, scope: SQL | undefined, cursor?: string) {
    const order = newestFirst(posts.createdAt, posts.id, cursor);
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(and(scope, order.where))
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => r);
    return { posts: await this.hydrate(viewerId, page.rows), next: page.next };
  }

  private async mediaIds(postId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.postId, postId));
    return rows.map((r) => r.id);
  }

  private async placeMedia(tx: SocialTx, postId: string, mediaIds: string[]): Promise<void> {
    for (const [position, id] of mediaIds.entries()) {
      await tx.update(media).set({ postId, position }).where(eq(media.id, id));
    }
  }

  /** Descripciones de las fotos; las que no vienen se quedan como estaban. */
  private async describe(
    tx: SocialTx,
    { mediaIds, alts = {} }: Pick<PostCreate, 'mediaIds' | 'alts'>,
  ): Promise<void> {
    for (const id of mediaIds) {
      const alt = alts[id];
      if (alt !== undefined)
        await tx
          .update(media)
          .set({ alt: alt || null })
          .where(eq(media.id, id));
    }
  }

  private async mine(
    table: typeof likes | typeof saves | typeof reposts,
    postColumn: typeof likes.postId | typeof saves.postId | typeof reposts.postId,
    accountColumn: typeof likes.accountId | typeof saves.accountId | typeof reposts.accountId,
    viewerId: string,
    ids: string[],
  ): Promise<Set<string>> {
    const rows = await this.ctx.db
      .select({ id: postColumn })
      .from(table)
      .where(and(eq(accountColumn, viewerId), inArray(postColumn, ids)));
    return new Set(rows.map((r) => r.id));
  }
}

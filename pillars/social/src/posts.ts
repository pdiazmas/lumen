import {
  LumenError,
  type Post,
  type PostCreate,
  type PostPage,
  type PostUpdate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { SocialContext, SocialTx } from './context';
import { countPerPost } from './counts';
import { toMedia, type MediaService } from './media';
import { newestFirst, PAGE_SIZE, pageOf } from './pagination';
import { likes, media, posts, saves } from './schema';
import type { Tagging } from './tagging';
import type { PostRow, Visibility } from './visibility';

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Publicaciones y carruseles (SOC-04): crear, editar, reordenar y borrar. */
export class PostService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly media: MediaService,
    private readonly tagging: Tagging,
  ) {}

  async create(authorId: string, input: PostCreate): Promise<Post> {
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
      createdAt: this.ctx.clock.now(),
    };
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(posts).values(post);
      await this.placeMedia(tx, post.id, input.mediaIds);
      await this.tagging.tagPost(tx, post, input.caption);
    });
    return this.get(authorId, post.id);
  }

  /** Editar tras publicar, incluido el orden del carrusel (con las mismas fotos). */
  async update(authorId: string, postId: string, input: PostUpdate): Promise<Post> {
    const post = await this.visibility.ownPost(authorId, postId);
    const current = await this.mediaIds(postId);
    if (!sameSet(current, input.mediaIds)) throw new LumenError('VALIDATION_FAILED');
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
      await this.tagging.tagPost(tx, post, input.caption);
    });
    return this.get(authorId, postId);
  }

  async remove(authorId: string, postId: string): Promise<void> {
    await this.visibility.ownPost(authorId, postId);
    const rows = await this.ctx.db
      .delete(media)
      .where(eq(media.postId, postId))
      .returning({ objectKey: media.objectKey, posterKey: media.posterKey });
    await this.ctx.db.delete(posts).where(eq(posts.id, postId));
    await this.media.deleteObjects(rows);
  }

  async get(viewerId: string, postId: string): Promise<Post> {
    const [post] = await this.hydrate(viewerId, [await this.visibility.post(viewerId, postId)]);
    if (!post) throw new LumenError('NOT_FOUND');
    return post;
  }

  /** Cuadrícula del perfil: no se ve si la cuenta es privada y no la sigues. */
  async byAuthor(
    viewerId: string,
    authorId: string,
    cursor?: string,
    reelsOnly = false,
  ): Promise<PostPage> {
    if (!(await this.visibility.canSee(viewerId, authorId))) throw new LumenError('FORBIDDEN');
    const order = newestFirst(posts.createdAt, posts.id, cursor);
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.authorId, authorId),
          reelsOnly ? eq(posts.reel, true) : undefined,
          order.where,
        ),
      )
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => r);
    return { posts: await this.hydrate(viewerId, page.rows), next: page.next };
  }

  async count(authorId: string): Promise<number> {
    const [row] = await this.ctx.db
      .select({ n: count() })
      .from(posts)
      .where(eq(posts.authorId, authorId));
    return row?.n ?? 0;
  }

  /** Completa las filas con autor, fotos, recuentos y lo que ha hecho quien mira. */
  async hydrate(viewerId: string, rows: PostRow[]): Promise<Post[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [authors, photos, likeCounts, commentCounts, liked, saved] = await Promise.all([
      this.ctx.identity.profiles([...new Set(rows.map((r) => r.authorId))]),
      this.ctx.db
        .select()
        .from(media)
        .where(inArray(media.postId, ids))
        .orderBy(asc(media.position)),
      countPerPost(this.ctx.db, 'likes', ids),
      countPerPost(this.ctx.db, 'comments', ids),
      this.mine(likes, likes.postId, likes.accountId, viewerId, ids),
      this.mine(saves, saves.postId, saves.accountId, viewerId, ids),
    ]);
    const byAuthor = new Map(authors.map((a) => [a.accountId, a]));
    return rows.flatMap((row) => {
      const author = byAuthor.get(row.authorId);
      if (!author) return [];
      const own = row.authorId === viewerId;
      return [
        {
          id: row.id,
          author,
          media: photos.filter((p) => p.postId === row.id).map(toMedia),
          caption: row.caption,
          location: row.location,
          aiGenerated: row.aiGenerated,
          hideLikes: row.hideLikes,
          reel: row.reel,
          music: row.music,
          createdAt: row.createdAt.toISOString(),
          likes: row.hideLikes && !own ? null : (likeCounts.get(row.id) ?? 0),
          comments: commentCounts.get(row.id) ?? 0,
          liked: liked.has(row.id),
          saved: saved.has(row.id),
          own,
        },
      ];
    });
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(posts).where(eq(posts.authorId, accountId));
    await this.media.removeOwnedBy(accountId);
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

  private async mine(
    table: typeof likes | typeof saves,
    postColumn: typeof likes.postId | typeof saves.postId,
    accountColumn: typeof likes.accountId | typeof saves.accountId,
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

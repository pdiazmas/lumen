import { LumenError, type Collection, type PostPage, type SavedOverview } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, inArray, isNotNull, type SQL } from 'drizzle-orm';
import type { SocialContext } from './context';
import { newestFirst, PAGE_SIZE, pageOf } from './pagination';
import type { PostService } from './posts';
import { orGone } from './queries';
import { collections, media, posts, saves } from './schema';
import type { Visibility } from './visibility';

const COLLECTIONS_MAX = 100;

/** Guardar publicaciones en «Todo» y en colecciones privadas (SOC-17). */
export class SaveService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly posts: PostService,
  ) {}

  async save(accountId: string, postId: string, collectionId: string | null): Promise<void> {
    await this.visibility.post(accountId, postId);
    if (collectionId) await this.ownCollection(accountId, collectionId);
    const values = { accountId, postId, collectionId, createdAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(saves)
      .values(values)
      .onConflictDoUpdate({ target: [saves.accountId, saves.postId], set: { collectionId } })
      .catch(orGone);
  }

  async unsave(accountId: string, postId: string): Promise<void> {
    await this.ctx.db
      .delete(saves)
      .where(and(eq(saves.accountId, accountId), eq(saves.postId, postId)));
  }

  /** «Todo» y las colecciones, contando solo lo que aún se puede ver. */
  async overview(accountId: string): Promise<SavedOverview> {
    const visible = await this.visibility.postFilter(accountId);
    const [owned, totals, covers] = await Promise.all([
      this.ctx.db
        .select()
        .from(collections)
        .where(eq(collections.ownerId, accountId))
        .orderBy(asc(collections.createdAt)),
      this.ctx.db
        .select({ id: saves.collectionId, n: count() })
        .from(saves)
        .innerJoin(posts, eq(posts.id, saves.postId))
        .where(and(eq(saves.accountId, accountId), visible))
        .groupBy(saves.collectionId),
      this.covers(accountId, visible),
    ]);
    const countOf = new Map(totals.map((t) => [t.id, t.n]));
    return {
      all: {
        count: totals.reduce((sum, t) => sum + t.n, 0),
        cover: covers.get(null) ?? null,
      },
      collections: owned.map<Collection>((c) => ({
        id: c.id,
        name: c.name,
        count: countOf.get(c.id) ?? 0,
        cover: covers.get(c.id) ?? null,
      })),
    };
  }

  /** Guardados, los últimos primero; de una colección si se indica. */
  async list(accountId: string, collectionId?: string, cursor?: string): Promise<PostPage> {
    if (collectionId) await this.ownCollection(accountId, collectionId);
    const order = newestFirst(saves.createdAt, saves.postId, cursor);
    const filter = await this.visibility.postFilter(accountId);
    const rows = await this.ctx.db
      .select({ post: posts, savedAt: saves.createdAt })
      .from(saves)
      .innerJoin(posts, eq(posts.id, saves.postId))
      .where(
        and(
          eq(saves.accountId, accountId),
          collectionId ? eq(saves.collectionId, collectionId) : undefined,
          filter,
          order.where,
        ),
      )
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => ({ createdAt: r.savedAt, id: r.post.id }));
    return {
      posts: await this.posts.hydrate(
        accountId,
        page.rows.map((r) => r.post),
      ),
      next: page.next,
    };
  }

  async createCollection(accountId: string, name: string): Promise<Collection> {
    const [owned] = await this.ctx.db
      .select({ n: count() })
      .from(collections)
      .where(eq(collections.ownerId, accountId));
    if ((owned?.n ?? 0) >= COLLECTIONS_MAX) throw new LumenError('VALIDATION_FAILED');
    const id = uuidv7();
    await this.ctx.db
      .insert(collections)
      .values({ id, ownerId: accountId, name, createdAt: this.ctx.clock.now() });
    return { id, name, count: 0, cover: null };
  }

  async renameCollection(accountId: string, collectionId: string, name: string): Promise<void> {
    await this.ownCollection(accountId, collectionId);
    await this.ctx.db.update(collections).set({ name }).where(eq(collections.id, collectionId));
  }

  /** Borrar una colección deja sus publicaciones en «Todo». */
  async deleteCollection(accountId: string, collectionId: string): Promise<void> {
    await this.ownCollection(accountId, collectionId);
    await this.ctx.db.delete(collections).where(eq(collections.id, collectionId));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(saves).where(eq(saves.accountId, accountId));
    await this.ctx.db.delete(collections).where(eq(collections.ownerId, accountId));
  }

  private async ownCollection(accountId: string, collectionId: string): Promise<void> {
    const [row] = await this.ctx.db
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.id, collectionId), eq(collections.ownerId, accountId)));
    if (!row) throw new LumenError('NOT_FOUND');
  }

  /** Portada de «Todo» (clave null) y de cada colección: la primera foto del último guardado. */
  private async covers(accountId: string, visible: SQL): Promise<Map<string | null, string>> {
    const mine = and(eq(saves.accountId, accountId), visible);
    const [newest, perCollection] = await Promise.all([
      this.ctx.db
        .select({ postId: saves.postId })
        .from(saves)
        .innerJoin(posts, eq(posts.id, saves.postId))
        .where(mine)
        .orderBy(desc(saves.createdAt))
        .limit(1),
      this.ctx.db
        .selectDistinctOn([saves.collectionId], {
          collectionId: saves.collectionId,
          postId: saves.postId,
        })
        .from(saves)
        .innerJoin(posts, eq(posts.id, saves.postId))
        .where(and(mine, isNotNull(saves.collectionId)))
        .orderBy(saves.collectionId, desc(saves.createdAt)),
    ]);
    const firstPost = new Map<string | null, string>(
      perCollection.map((r) => [r.collectionId, r.postId]),
    );
    if (newest[0]) firstPost.set(null, newest[0].postId);
    if (!firstPost.size) return new Map();
    const photos = await this.ctx.db
      .select({ postId: media.postId, id: media.id })
      .from(media)
      .where(and(inArray(media.postId, [...new Set(firstPost.values())]), eq(media.position, 0)));
    const photoOf = new Map(photos.map((p) => [p.postId, p.id]));
    return new Map(
      [...firstPost].flatMap(([key, postId]) => {
        const photo = photoOf.get(postId);
        return photo ? [[key, photo] as const] : [];
      }),
    );
  }
}

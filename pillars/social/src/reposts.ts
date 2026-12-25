import { LumenError, type RepostPage } from '@lumen/contracts';
import { and, eq, or } from 'drizzle-orm';
import type { SocialContext } from './context';
import { newestFirst, PAGE_SIZE, pageOf } from './pagination';
import type { PostService } from './posts';
import { postsOf } from './queries';
import type { SafetyService } from './safety';
import { posts, profiles, reposts } from './schema';
import type { Visibility } from './visibility';

/**
 * Reposts con nota (SOC-14): solo de publicaciones de cuentas públicas cuyo autor lo permite. En
 * el perfil, cada uno lleva la publicación original con su autor.
 */
export class RepostService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly safety: SafetyService,
    private readonly posts: PostService,
  ) {}

  async create(accountId: string, postId: string, note: string | null): Promise<void> {
    await this.ctx.identity.assertModeOn(accountId);
    const post = await this.visibility.post(accountId, postId);
    if (post.authorId === accountId) throw new LumenError('VALIDATION_FAILED');
    const [author] = await this.ctx.db
      .select({ private: profiles.private })
      .from(profiles)
      .where(eq(profiles.accountId, post.authorId));
    if (author?.private || !(await this.safety.allows(post.authorId, accountId, 'reposts'))) {
      throw new LumenError('FORBIDDEN');
    }
    const values = { note: note || null, createdAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(reposts)
      .values({ accountId, postId, ...values })
      .onConflictDoUpdate({ target: [reposts.accountId, reposts.postId], set: values });
  }

  async remove(accountId: string, postId: string): Promise<void> {
    await this.ctx.db
      .delete(reposts)
      .where(and(eq(reposts.accountId, accountId), eq(reposts.postId, postId)));
  }

  /** Pestaña de reposts del perfil: solo los originales que quien mira puede ver. */
  async list(viewerId: string, accountId: string, cursor?: string): Promise<RepostPage> {
    if (!(await this.visibility.canSee(viewerId, accountId))) throw new LumenError('FORBIDDEN');
    const order = newestFirst(reposts.createdAt, reposts.postId, cursor);
    const rows = await this.ctx.db
      .select({ post: posts, note: reposts.note, at: reposts.createdAt })
      .from(reposts)
      .innerJoin(posts, eq(posts.id, reposts.postId))
      .where(
        and(
          eq(reposts.accountId, accountId),
          await this.visibility.postFilter(viewerId),
          order.where,
        ),
      )
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => ({ createdAt: r.at, id: r.post.id }));
    const hydrated = new Map(
      (
        await this.posts.hydrate(
          viewerId,
          page.rows.map((r) => r.post),
        )
      ).map((p) => [p.id, p]),
    );
    return {
      reposts: page.rows.flatMap((r) => {
        const post = hydrated.get(r.post.id);
        return post ? [{ post, note: r.note, at: r.at.toISOString() }] : [];
      }),
      next: page.next,
    };
  }

  /** Al bloquear: se quitan los reposts de las publicaciones de la otra cuenta. */
  async removeBetween(a: string, b: string): Promise<void> {
    const of = (reposter: string, author: string) =>
      and(eq(reposts.accountId, reposter), postsOf(this.ctx.db, reposts.postId, author));
    await this.ctx.db.delete(reposts).where(or(of(a, b), of(b, a)));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(reposts).where(eq(reposts.accountId, accountId));
  }
}

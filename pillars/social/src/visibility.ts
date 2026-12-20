import { LumenError } from '@lumen/contracts';
import { and, eq, inArray, notInArray, or, type SQL } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { follows, posts, profiles } from './schema';

export type PostRow = typeof posts.$inferSelect;

/**
 * Quién ve qué (SOC-02, NUC-19): lo propio siempre; lo ajeno si la cuenta está activa, no hay
 * bloqueo y es pública o la sigues. Lo que no se puede ver se trata como si no existiera.
 */
export class Visibility {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
  ) {}

  async canSee(viewerId: string, authorId: string): Promise<boolean> {
    if (viewerId === authorId) return true;
    const [author] = await this.ctx.identity.profiles([authorId]);
    if (!author || (await this.ctx.identity.isBlockedBetween(viewerId, authorId))) return false;
    return !(await this.follows.locked(viewerId, authorId));
  }

  async post(viewerId: string, postId: string): Promise<PostRow> {
    const [row] = await this.ctx.db.select().from(posts).where(eq(posts.id, postId));
    if (!row || !(await this.canSee(viewerId, row.authorId))) throw new LumenError('NOT_FOUND');
    return row;
  }

  async ownPost(authorId: string, postId: string): Promise<PostRow> {
    const [row] = await this.ctx.db
      .select()
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.authorId, authorId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Condición SQL sobre los autores de publicaciones que puede ver quien mira. */
  async postFilter(viewerId: string): Promise<SQL> {
    const blocked = await this.ctx.identity.blockedIds(viewerId);
    const followed = this.ctx.db
      .select({ id: follows.followeeId })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.status, 'following')));
    const privateAccounts = this.ctx.db
      .select({ id: profiles.accountId })
      .from(profiles)
      .where(eq(profiles.private, true));
    return and(
      notInArray(posts.authorId, blocked),
      or(
        eq(posts.authorId, viewerId),
        inArray(posts.authorId, followed),
        notInArray(posts.authorId, privateAccounts),
      ),
    )!;
  }
}

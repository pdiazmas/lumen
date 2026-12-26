import { LumenError } from '@lumen/contracts';
import { and, eq, inArray, isNull, notInArray, or, type SQL } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { readableComments } from './queries';
import {
  bestFriends,
  comments,
  follows,
  highlightStories,
  posts,
  profiles,
  stories,
} from './schema';

export type PostRow = typeof posts.$inferSelect;
export type StoryRow = typeof stories.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;

/** Publicación a la vista: ni archivada por su autora ni retirada por moderación. */
export const PUBLISHED = and(eq(posts.archived, false), isNull(posts.removedAt))!;
/** Comentario a la vista: ni oculto por los filtros de quien publica ni retirado. */
export const SHOWN = and(eq(comments.hidden, false), isNull(comments.removedAt))!;
/** Si una publicación solo la ve su autora. */
export const isShelved = (row: PostRow) => row.archived || row.removedAt !== null;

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
    const own = row?.authorId === viewerId;
    if (!row || (isShelved(row) && !own) || !(await this.canSee(viewerId, row.authorId))) {
      throw new LumenError('NOT_FOUND');
    }
    return row;
  }

  /** Un comentario que quien mira tiene a la vista; los ocultos y retirados no existen para ella. */
  async comment(viewerId: string, commentId: string): Promise<CommentRow> {
    const blocked = await this.ctx.identity.blockedIds(viewerId);
    const [row] = await this.ctx.db
      .select({ comment: comments })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      .where(and(eq(comments.id, commentId), readableComments(viewerId, blocked)));
    if (!row) throw new LumenError('NOT_FOUND');
    await this.post(viewerId, row.comment.postId);
    return row.comment;
  }

  async ownPost(authorId: string, postId: string): Promise<PostRow> {
    const [row] = await this.ctx.db
      .select()
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.authorId, authorId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** La autora la ha puesto solo para sus mejores amigos y quien mira no está en la lista. */
  async audienceAllows(viewerId: string, story: StoryRow): Promise<boolean> {
    if (story.audience === 'todos' || story.authorId === viewerId) return true;
    return this.isBestFriend(story.authorId, viewerId);
  }

  async isBestFriend(ownerId: string, friendId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ id: bestFriends.friendId })
      .from(bestFriends)
      .where(and(eq(bestFriends.ownerId, ownerId), eq(bestFriends.friendId, friendId)));
    return !!row;
  }

  /**
   * Una historia se ve 24 horas (o siempre si está en una destacada) por quien puede ver a su
   * autora y entra en su público (SOC-08, SOC-09).
   */
  async canSeeStory(viewerId: string, story: StoryRow): Promise<boolean> {
    if (story.authorId === viewerId) return true;
    if (story.removedAt) return false;
    if (story.expiresAt <= this.ctx.clock.now() && !(await this.highlighted(story.id))) {
      return false;
    }
    return (
      (await this.canSee(viewerId, story.authorId)) && (await this.audienceAllows(viewerId, story))
    );
  }

  async story(viewerId: string, storyId: string): Promise<StoryRow> {
    const [row] = await this.ctx.db.select().from(stories).where(eq(stories.id, storyId));
    if (!row || !(await this.canSeeStory(viewerId, row))) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async highlighted(storyId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ id: highlightStories.highlightId })
      .from(highlightStories)
      .where(eq(highlightStories.storyId, storyId))
      .limit(1);
    return !!row;
  }

  /** Condición SQL sobre las publicaciones que puede ver quien mira, sin las archivadas ni las retiradas. */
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
      PUBLISHED,
      notInArray(posts.authorId, blocked),
      or(
        eq(posts.authorId, viewerId),
        inArray(posts.authorId, followed),
        notInArray(posts.authorId, privateAccounts),
      ),
    )!;
  }
}

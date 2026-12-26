import { LumenError } from '@lumen/contracts';
import { and, eq, gt, inArray, isNull, ne, notInArray, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { noneOf, readableComments } from './queries';
import {
  bestFriends,
  comments,
  follows,
  highlightStories,
  postCollaborators,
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
    return (
      (await this.reachable(viewerId, authorId)) && !(await this.follows.locked(viewerId, authorId))
    );
  }

  /** Cuenta activa y sin bloqueo, sea o no privada. */
  private async reachable(viewerId: string, authorId: string): Promise<boolean> {
    const [author] = await this.ctx.identity.profiles([authorId]);
    return !!author && !(await this.ctx.identity.isBlockedBetween(viewerId, authorId));
  }

  /** Publicaciones que una cuenta firma o a las que está invitada, aunque no siga a su autora. */
  private sharedWith(viewerId: string) {
    return this.ctx.db
      .select({ id: postCollaborators.postId })
      .from(postCollaborators)
      .where(
        and(eq(postCollaborators.accountId, viewerId), ne(postCollaborators.status, 'rechazada')),
      );
  }

  /** Una publicación ajena: por su autora o porque ella la comparte con quien mira (SOC-16). */
  private async canSeePost(viewerId: string, row: PostRow): Promise<boolean> {
    if (row.authorId === viewerId) return true;
    if (isShelved(row) || !(await this.reachable(viewerId, row.authorId))) return false;
    if (!(await this.follows.locked(viewerId, row.authorId))) return true;
    const shared = and(eq(posts.id, row.id), inArray(posts.id, this.sharedWith(viewerId)));
    return (await this.ctx.db.$count(posts, shared)) > 0;
  }

  async post(viewerId: string, postId: string): Promise<PostRow> {
    const [row] = await this.ctx.db.select().from(posts).where(eq(posts.id, postId));
    if (!row || !(await this.canSeePost(viewerId, row))) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Un comentario que quien mira tiene a la vista; los ocultos y retirados no existen para ella. */
  async comment(viewerId: string, commentId: string): Promise<CommentRow> {
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const [row] = await this.ctx.db
      .select()
      .from(comments)
      .where(and(eq(comments.id, commentId), readableComments(this.ctx.db, viewerId, unseen)));
    if (!row) throw new LumenError('NOT_FOUND');
    await this.post(viewerId, row.postId);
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

  /** Condición SQL: la cuenta de `author` es la de quien mira, es pública o la sigue. */
  private openTo(viewerId: string, author: PgColumn): SQL {
    const followed = this.ctx.db
      .select({ id: follows.followeeId })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.status, 'following')));
    const privateAccounts = this.ctx.db
      .select({ id: profiles.accountId })
      .from(profiles)
      .where(eq(profiles.private, true));
    return or(
      eq(author, viewerId),
      inArray(author, followed),
      notInArray(author, privateAccounts),
    )!;
  }

  /** Condición SQL sobre las historias que puede ver quien mira, sin mirar si han caducado. */
  async storyFilter(viewerId: string): Promise<SQL> {
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const closeTo = this.ctx.db
      .select({ id: bestFriends.ownerId })
      .from(bestFriends)
      .where(eq(bestFriends.friendId, viewerId));
    return or(
      eq(stories.authorId, viewerId),
      and(
        isNull(stories.removedAt),
        noneOf(stories.authorId, unseen),
        this.openTo(viewerId, stories.authorId),
        or(eq(stories.audience, 'todos'), inArray(stories.authorId, closeTo)),
      ),
    )!;
  }

  /** Como `storyFilter`, solo las que aún se abren: de hoy o guardadas en una destacada. */
  async openStoryFilter(viewerId: string): Promise<SQL> {
    const kept = this.ctx.db.select({ id: highlightStories.storyId }).from(highlightStories);
    return and(
      await this.storyFilter(viewerId),
      or(gt(stories.expiresAt, this.ctx.clock.now()), inArray(stories.id, kept)),
    )!;
  }

  /** Condición SQL sobre las publicaciones que puede ver quien mira, sin las archivadas ni las retiradas. */
  async postFilter(viewerId: string): Promise<SQL> {
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    return and(
      PUBLISHED,
      noneOf(posts.authorId, unseen),
      or(this.openTo(viewerId, posts.authorId), inArray(posts.id, this.sharedWith(viewerId))),
    )!;
  }
}

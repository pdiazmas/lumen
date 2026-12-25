import { LumenError, type Comment, type CommentPage, type LikeResponse } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, gt, inArray, notInArray, or } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import { PAGE_SIZE, decodeCursor, encodeCursor } from './pagination';
import { commentLikes, comments, likes, mentions } from './schema';
import type { SafetyService } from './safety';
import type { Tagging } from './tagging';
import { SHOWN, type Visibility } from './visibility';

/** Me gusta y comentarios (SOC-17), con menciones en los comentarios (SOC-30). */
export class InteractionService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly tagging: Tagging,
    private readonly safety: SafetyService,
  ) {}

  async like(viewerId: string, postId: string): Promise<LikeResponse> {
    await this.ctx.identity.assertModeOn(viewerId);
    await this.visibility.post(viewerId, postId);
    await this.ctx.db
      .insert(likes)
      .values({ postId, accountId: viewerId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
    return this.likeState(viewerId, postId);
  }

  async unlike(viewerId: string, postId: string): Promise<LikeResponse> {
    await this.visibility.post(viewerId, postId);
    await this.ctx.db
      .delete(likes)
      .where(and(eq(likes.postId, postId), eq(likes.accountId, viewerId)));
    return this.likeState(viewerId, postId);
  }

  /**
   * Comentar respeta los controles de la autora (SOC-24): si no deja, se rechaza; si es una cuenta
   * restringida o lleva una palabra oculta, se guarda oculto y sin avisar a nadie.
   */
  async comment(viewerId: string, postId: string, body: string): Promise<Comment> {
    await this.ctx.identity.assertModeOn(viewerId);
    const post = await this.visibility.post(viewerId, postId);
    await this.safety.assertCanComment(post.authorId, viewerId);
    const hidden = await this.safety.hidesComment(post.authorId, viewerId, body);
    const id = uuidv7();
    const mentioned = hidden ? [] : await this.tagging.mentionedIds(viewerId, body);
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .insert(comments)
        .values({ id, postId, authorId: viewerId, body, hidden, createdAt: this.ctx.clock.now() });
      await this.tagging.insertMentions(tx, { postId, commentId: id }, viewerId, mentioned);
    });
    const [created] = await this.comments(viewerId, postId, undefined, id);
    if (!created) throw new LumenError('NOT_FOUND');
    return created;
  }

  /** Comentarios en orden de llegada, sin los de cuentas bloqueadas ni los ocultos de otros. */
  async list(viewerId: string, postId: string, cursor?: string): Promise<CommentPage> {
    const rows = await this.comments(viewerId, postId, cursor);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      comments: page,
      next:
        rows.length > PAGE_SIZE && last ? encodeCursor(new Date(last.createdAt), last.id) : null,
    };
  }

  /** Borra quien lo escribió o el autor de la publicación. */
  async deleteComment(viewerId: string, commentId: string): Promise<void> {
    const [row] = await this.ctx.db.select().from(comments).where(eq(comments.id, commentId));
    if (!row) throw new LumenError('NOT_FOUND');
    const post = await this.visibility.post(viewerId, row.postId);
    if (row.authorId !== viewerId && post.authorId !== viewerId) {
      throw new LumenError('NOT_FOUND');
    }
    await this.ctx.db.delete(comments).where(eq(comments.id, commentId));
  }

  async likeComment(viewerId: string, commentId: string, liked: boolean): Promise<void> {
    const [row] = await this.ctx.db
      .select({ postId: comments.postId })
      .from(comments)
      .where(eq(comments.id, commentId));
    if (!row) throw new LumenError('NOT_FOUND');
    await this.visibility.post(viewerId, row.postId);
    const mine = and(eq(commentLikes.commentId, commentId), eq(commentLikes.accountId, viewerId));
    if (!liked) {
      await this.ctx.db.delete(commentLikes).where(mine);
      return;
    }
    await this.ctx.identity.assertModeOn(viewerId);
    await this.ctx.db
      .insert(commentLikes)
      .values({ commentId, accountId: viewerId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(likes).where(eq(likes.accountId, accountId));
    await this.ctx.db.delete(commentLikes).where(eq(commentLikes.accountId, accountId));
    await this.ctx.db.delete(comments).where(eq(comments.authorId, accountId));
    // Las menciones a la cuenta y las que hizo se van con ella (EST-25).
    await this.ctx.db
      .delete(mentions)
      .where(or(eq(mentions.accountId, accountId), eq(mentions.actorId, accountId)));
  }

  private async likeState(viewerId: string, postId: string): Promise<LikeResponse> {
    const post = await this.visibility.post(viewerId, postId);
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(likes)
      .where(eq(likes.postId, postId));
    const [mine] = await this.ctx.db
      .select({ id: likes.accountId })
      .from(likes)
      .where(and(eq(likes.postId, postId), eq(likes.accountId, viewerId)));
    const own = post.authorId === viewerId;
    const hidden =
      !own && (post.hideLikes || (await this.safety.settings(viewerId)).hideLikeCounts);
    return { liked: !!mine, likes: hidden ? null : (total?.n ?? 0) };
  }

  private async comments(
    viewerId: string,
    postId: string,
    cursor?: string,
    onlyId?: string,
  ): Promise<Comment[]> {
    const post = await this.visibility.post(viewerId, postId);
    const blocked = await this.ctx.identity.blockedIds(viewerId);
    const after = decodeCursor(cursor);
    const rows = await this.ctx.db
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.postId, postId),
          notInArray(comments.authorId, blocked),
          post.authorId === viewerId ? undefined : or(SHOWN, eq(comments.authorId, viewerId)),
          onlyId ? eq(comments.id, onlyId) : undefined,
          after
            ? or(
                gt(comments.createdAt, after.at),
                and(eq(comments.createdAt, after.at), gt(comments.id, after.id)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .limit(PAGE_SIZE + 1);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [authors, totals, mine] = await Promise.all([
      socialCards(this.ctx, [...new Set(rows.map((r) => r.authorId))], viewerId),
      this.ctx.db
        .select({ id: commentLikes.commentId, n: count() })
        .from(commentLikes)
        .where(inArray(commentLikes.commentId, ids))
        .groupBy(commentLikes.commentId),
      this.ctx.db
        .select({ id: commentLikes.commentId })
        .from(commentLikes)
        .where(and(eq(commentLikes.accountId, viewerId), inArray(commentLikes.commentId, ids))),
    ]);
    const byAuthor = new Map(authors.map((a) => [a.accountId, a]));
    const likeTotals = new Map(totals.map((t) => [t.id, t.n]));
    const liked = new Set(mine.map((m) => m.id));
    return rows.flatMap((row) => {
      const author = byAuthor.get(row.authorId);
      if (!author) return [];
      return [
        {
          id: row.id,
          author,
          body: row.body,
          createdAt: row.createdAt.toISOString(),
          likes: likeTotals.get(row.id) ?? 0,
          liked: liked.has(row.id),
          canDelete: row.authorId === viewerId || post.authorId === viewerId,
          hidden: row.hidden || row.removedAt !== null,
        },
      ];
    });
  }
}

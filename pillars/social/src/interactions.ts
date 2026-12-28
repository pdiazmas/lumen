import {
  LumenError,
  type Comment,
  type CommentPage,
  type LikeResponse,
  type PeoplePage,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, gt, inArray, or } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import { decodeCursor, newestFirst, PAGE_SIZE, pageOf } from './pagination';
import { noneOf, postsOf, readableComments, orGone } from './queries';
import { commentLikes, comments, likes, mentions } from './schema';
import type { FollowService } from './follows';
import type { SafetyService } from './safety';
import type { Tagging } from './tagging';
import type { CommentRow, PostRow, Visibility } from './visibility';

/** Lo que ya no se ve se trata como si no existiera; cualquier otro fallo sigue su camino. */
function unlessMissing(error: unknown): null {
  if (error instanceof LumenError && error.code === 'NOT_FOUND') return null;
  throw error;
}

/** Me gusta y comentarios (SOC-17), con menciones en los comentarios (SOC-30). */
export class InteractionService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly tagging: Tagging,
    private readonly safety: SafetyService,
    private readonly follows: FollowService,
  ) {}

  async like(viewerId: string, postId: string): Promise<LikeResponse> {
    await this.ctx.identity.assertModeOn(viewerId);
    const post = await this.visibility.post(viewerId, postId);
    await this.ctx.db
      .insert(likes)
      .values({ postId, accountId: viewerId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing()
      .catch(orGone);
    return this.likeState(viewerId, post);
  }

  /** Quitar lo propio se puede siempre, aunque la publicación ya no se vea. */
  async unlike(viewerId: string, postId: string): Promise<LikeResponse> {
    await this.ctx.db
      .delete(likes)
      .where(and(eq(likes.postId, postId), eq(likes.accountId, viewerId)));
    const post = await this.visibility.post(viewerId, postId).catch(unlessMissing);
    return post ? this.likeState(viewerId, post) : { liked: false, likes: null };
  }

  /** Quién ha dado me gusta, lo último primero; con el recuento oculto, solo quien publicó. */
  async likers(viewerId: string, postId: string, cursor?: string): Promise<PeoplePage> {
    const post = await this.visibility.post(viewerId, postId);
    if (await this.likesHidden(viewerId, post)) throw new LumenError('FORBIDDEN');
    const order = newestFirst(likes.createdAt, likes.accountId, cursor);
    const rows = await this.ctx.db
      .select({ id: likes.accountId, createdAt: likes.createdAt })
      .from(likes)
      .where(
        and(
          eq(likes.postId, postId),
          noneOf(likes.accountId, await this.ctx.identity.unseenIds(viewerId)),
          order.where,
        ),
      )
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => r);
    const ids = page.rows.map((r) => r.id);
    return { people: await this.follows.people(viewerId, ids), next: page.next };
  }

  private async likesHidden(viewerId: string, post: PostRow): Promise<boolean> {
    if (post.authorId === viewerId) return false;
    return post.hideLikes || (await this.safety.settings(viewerId)).hideLikeCounts;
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
    const createdAt = this.ctx.clock.now();
    await this.ctx.db
      .transaction(async (tx) => {
        await tx
          .insert(comments)
          .values({ id, postId, authorId: viewerId, body, hidden, createdAt });
        await this.tagging.insertMentions(tx, { postId, commentId: id }, viewerId, mentioned);
      })
      .catch(orGone);
    const [created] = await this.hydrate(viewerId, post, [
      await this.visibility.comment(viewerId, id),
    ]);
    if (!created) throw new LumenError('NOT_FOUND');
    return created;
  }

  /** Comentarios en orden de llegada, sin los de cuentas bloqueadas ni los ocultos de otros. */
  async list(viewerId: string, postId: string, cursor?: string): Promise<CommentPage> {
    const post = await this.visibility.post(viewerId, postId);
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const after = decodeCursor(cursor);
    const rows = await this.ctx.db
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.postId, postId),
          readableComments(this.ctx.db, viewerId, unseen),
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
    const page = pageOf(rows, (row) => row);
    return {
      comments: await this.hydrate(viewerId, post, page.rows),
      next: page.next,
    };
  }

  /** Borra quien lo escribió, siempre, o quien publicó. */
  async deleteComment(viewerId: string, commentId: string): Promise<void> {
    const removed = await this.ctx.db
      .delete(comments)
      .where(
        and(
          eq(comments.id, commentId),
          or(eq(comments.authorId, viewerId), postsOf(this.ctx.db, comments.postId, viewerId)),
        ),
      )
      .returning({ id: comments.id });
    if (!removed.length) throw new LumenError('NOT_FOUND');
  }

  async likeComment(viewerId: string, commentId: string, liked: boolean): Promise<void> {
    if (!liked) {
      await this.ctx.db
        .delete(commentLikes)
        .where(and(eq(commentLikes.commentId, commentId), eq(commentLikes.accountId, viewerId)));
      return;
    }
    await this.ctx.identity.assertModeOn(viewerId);
    await this.visibility.comment(viewerId, commentId);
    await this.ctx.db
      .insert(commentLikes)
      .values({ commentId, accountId: viewerId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  /** Al bloquear: fuera los me gusta, comentarios y menciones entre las dos cuentas (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    const { db } = this.ctx;
    for (const [actor, owner] of [
      [a, b],
      [b, a],
    ] as const) {
      const written = db
        .select({ id: comments.id })
        .from(comments)
        .where(eq(comments.authorId, owner));
      await db
        .delete(commentLikes)
        .where(and(eq(commentLikes.accountId, actor), inArray(commentLikes.commentId, written)));
      await db
        .delete(likes)
        .where(and(eq(likes.accountId, actor), postsOf(db, likes.postId, owner)));
      await db
        .delete(comments)
        .where(and(eq(comments.authorId, actor), postsOf(db, comments.postId, owner)));
      await db
        .delete(mentions)
        .where(and(eq(mentions.actorId, actor), eq(mentions.accountId, owner)));
    }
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

  private async likeState(viewerId: string, post: PostRow): Promise<LikeResponse> {
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(likes)
      .where(eq(likes.postId, post.id));
    const [mine] = await this.ctx.db
      .select({ id: likes.accountId })
      .from(likes)
      .where(and(eq(likes.postId, post.id), eq(likes.accountId, viewerId)));
    const hidden = await this.likesHidden(viewerId, post);
    return { liked: !!mine, likes: hidden ? null : (total?.n ?? 0) };
  }

  /** Completa los comentarios con su autora, los me gusta y lo que quien mira puede hacer. */
  private async hydrate(viewerId: string, post: PostRow, rows: CommentRow[]): Promise<Comment[]> {
    if (!rows.length) return [];
    const ownPost = post.authorId === viewerId;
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
          canDelete: ownPost || row.authorId === viewerId,
          // A quien lo escribió no se le dice que se lo han ocultado: es lo que promete «Restringir».
          hidden: (ownPost && row.hidden) || row.removedAt !== null,
        },
      ];
    });
  }
}

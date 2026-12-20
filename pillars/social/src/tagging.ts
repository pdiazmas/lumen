import { extractTags } from '@lumen/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import type { SocialContext, SocialDb, SocialTx } from './context';
import { mentions, postTags } from './schema';

/**
 * Etiquetas y menciones de un texto (SOC-30). Solo se avisa a cuentas activas sin bloqueo con quien
 * escribe, y nunca a uno mismo.
 */
export class Tagging {
  constructor(private readonly ctx: SocialContext) {}

  async mentionedIds(actorId: string, text: string): Promise<string[]> {
    const ids: string[] = [];
    for (const username of extractTags(text).mentions) {
      const account = await this.ctx.identity.byUsername(username);
      if (!account || account.accountId === actorId) continue;
      if (await this.ctx.identity.isBlockedBetween(actorId, account.accountId)) continue;
      ids.push(account.accountId);
    }
    return ids;
  }

  /** Sustituye las etiquetas y menciones del pie de foto de una publicación. */
  async tagPost(
    tx: SocialTx,
    post: { id: string; authorId: string },
    caption: string,
  ): Promise<void> {
    const { hashtags } = extractTags(caption);
    const mentioned = await this.mentionedIds(post.authorId, caption);
    await tx.delete(postTags).where(eq(postTags.postId, post.id));
    if (hashtags.length) {
      await tx.insert(postTags).values(hashtags.map((tag) => ({ postId: post.id, tag })));
    }
    await tx.delete(mentions).where(and(eq(mentions.postId, post.id), isNull(mentions.commentId)));
    await this.insertMentions(tx, post.id, null, post.authorId, mentioned);
  }

  async insertMentions(
    db: SocialTx | SocialDb,
    postId: string,
    commentId: string | null,
    actorId: string,
    accountIds: string[],
  ): Promise<void> {
    if (!accountIds.length) return;
    const createdAt = this.ctx.clock.now();
    await db
      .insert(mentions)
      .values(
        accountIds.map((accountId) => ({ postId, commentId, accountId, actorId, createdAt })),
      );
  }
}

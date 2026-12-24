import { extractTags } from '@lumen/contracts';
import { and, eq, isNull, notInArray } from 'drizzle-orm';
import type { SocialContext, SocialDb, SocialTx } from './context';
import type { SafetyService } from './safety';
import { mentions, postTags } from './schema';

export interface CaptionTags {
  hashtags: string[];
  mentioned: string[];
}

/**
 * Etiquetas y menciones de un texto (SOC-30). Solo se avisa a cuentas activas sin bloqueo con quien
 * escribe, que dejan que las etiquete (SOC-24), y nunca a uno mismo.
 */
export class Tagging {
  constructor(
    private readonly ctx: SocialContext,
    private readonly safety: SafetyService,
  ) {}

  async mentionedIds(actorId: string, text: string): Promise<string[]> {
    const ids: string[] = [];
    for (const username of extractTags(text).mentions) {
      const account = await this.ctx.identity.byUsername(username);
      if (!account || account.accountId === actorId) continue;
      if (await this.ctx.identity.isBlockedBetween(actorId, account.accountId)) continue;
      if (!(await this.safety.allows(account.accountId, actorId, 'tags'))) continue;
      ids.push(account.accountId);
    }
    return ids;
  }

  /**
   * Etiquetas y cuentas a avisar de un pie de foto. Se calcula antes de la transacción, porque
   * consulta la identidad y los controles de cada cuenta.
   */
  async captionTags(authorId: string, caption: string): Promise<CaptionTags> {
    return {
      hashtags: extractTags(caption).hashtags,
      mentioned: await this.mentionedIds(authorId, caption),
    };
  }

  /** Sustituye las etiquetas y menciones del pie de foto de una publicación. */
  async tagPost(
    tx: SocialTx,
    post: { id: string; authorId: string },
    { hashtags, mentioned }: CaptionTags,
  ): Promise<void> {
    await tx.delete(postTags).where(eq(postTags.postId, post.id));
    if (hashtags.length) {
      await tx.insert(postTags).values(hashtags.map((tag) => ({ postId: post.id, tag })));
    }
    // Las menciones que siguen no se tocan: editar el pie no repite el aviso.
    const inCaption = and(eq(mentions.postId, post.id), isNull(mentions.commentId));
    await tx.delete(mentions).where(and(inCaption, notInArray(mentions.accountId, mentioned)));
    const kept = await tx.select({ id: mentions.accountId }).from(mentions).where(inCaption);
    const added = mentioned.filter((id) => !kept.some((row) => row.id === id));
    await this.insertMentions(tx, { postId: post.id }, post.authorId, added);
  }

  async insertMentions(
    db: SocialTx | SocialDb,
    where: { postId?: string; commentId?: string; storyId?: string },
    actorId: string,
    accountIds: string[],
  ): Promise<void> {
    if (!accountIds.length) return;
    const createdAt = this.ctx.clock.now();
    await db
      .insert(mentions)
      .values(accountIds.map((accountId) => ({ ...where, accountId, actorId, createdAt })));
  }
}

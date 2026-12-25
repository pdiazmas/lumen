import type { CaseEvidence, ModerationEnforcer, ModerationTarget } from '@lumen/contracts';
import { asc, eq } from 'drizzle-orm';
import type { SocialContext } from './context';
import { comments, media, posts, profiles, stories } from './schema';

const none: CaseEvidence = { text: null, mediaIds: [], messages: [], told: [] };

/**
 * Lo que Social hace con las decisiones de moderación (TRV-07): retirar y devolver publicaciones,
 * comentarios e historias, y enseñar al equipo el contenido denunciado.
 */
export class SocialModeration implements ModerationEnforcer {
  constructor(private readonly ctx: SocialContext) {}

  async remove(target: ModerationTarget, targetId: string): Promise<void> {
    await this.mark(target, targetId, this.ctx.clock.now());
  }

  async restore(target: ModerationTarget, targetId: string): Promise<void> {
    await this.mark(target, targetId, null);
  }

  async ownerOf(target: ModerationTarget, targetId: string) {
    if (target !== 'publicacion') return null;
    const [post] = await this.ctx.db
      .select({ accountId: posts.authorId })
      .from(posts)
      .where(eq(posts.id, targetId));
    return post ?? null;
  }

  async evidence(target: ModerationTarget, targetId: string): Promise<CaseEvidence> {
    const mediaOf = async (column: typeof media.postId | typeof media.storyId) =>
      (
        await this.ctx.db
          .select({ id: media.id })
          .from(media)
          .where(eq(column, targetId))
          .orderBy(asc(media.position))
      ).map((m) => m.id);
    if (target === 'publicacion') {
      const [post] = await this.ctx.db.select().from(posts).where(eq(posts.id, targetId));
      return post ? { ...none, text: post.caption, mediaIds: await mediaOf(media.postId) } : none;
    }
    if (target === 'comentario') {
      const [comment] = await this.ctx.db.select().from(comments).where(eq(comments.id, targetId));
      return comment ? { ...none, text: comment.body } : none;
    }
    if (target === 'historia') return { ...none, mediaIds: await mediaOf(media.storyId) };
    const [profile] = await this.ctx.db
      .select()
      .from(profiles)
      .where(eq(profiles.accountId, targetId));
    return profile
      ? {
          ...none,
          text: profile.bio || null,
          mediaIds: profile.photoMediaId ? [profile.photoMediaId] : [],
        }
      : none;
  }

  /** Retirar oculta a los demás sin borrar, para poder devolverlo si prospera una reclamación. */
  private async mark(target: ModerationTarget, targetId: string, removedAt: Date | null) {
    const removed = removedAt !== null;
    if (target === 'publicacion')
      await this.ctx.db
        .update(posts)
        .set({ removedAt, archived: removed })
        .where(eq(posts.id, targetId));
    if (target === 'comentario')
      await this.ctx.db
        .update(comments)
        .set({ removedAt, hidden: removed })
        .where(eq(comments.id, targetId));
    if (target === 'historia')
      await this.ctx.db.update(stories).set({ removedAt }).where(eq(stories.id, targetId));
  }
}

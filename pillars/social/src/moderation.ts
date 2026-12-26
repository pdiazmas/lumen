import type { CaseEvidence, ModerationEnforcer, ModerationTarget } from '@lumen/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { SocialContext } from './context';
import { comments, media, posts, profiles, reports, stories } from './schema';

/** Lo que se retira y se devuelve pieza a pieza; una cuenta la suspende la identidad. */
const CONTENT = { publicacion: posts, comentario: comments, historia: stories } as const;
const isContent = (target: ModerationTarget): target is keyof typeof CONTENT => target in CONTENT;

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
    if (!isContent(target)) return;
    await this.mark(target, targetId, null);
    // Lo devuelto se revisó: esas denuncias ya no lo apartan de Explorar y Reels.
    await this.ctx.db
      .update(reports)
      .set({ dismissedAt: this.ctx.clock.now() })
      .where(and(eq(reports.kind, target), eq(reports.targetId, targetId)));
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

  /**
   * Retirar oculta a los demás sin borrar, para poder devolverlo si prospera una reclamación. Lo que
   * su autora tenía archivado, o estaba oculto, vuelve como estaba (MED-04).
   */
  private async mark(target: ModerationTarget, targetId: string, removedAt: Date | null) {
    if (!isContent(target)) return;
    const table = CONTENT[target];
    await this.ctx.db.update(table).set({ removedAt }).where(eq(table.id, targetId));
  }
}

import type {
  CaseEvidence,
  ModerationEnforcer,
  ModerationTarget,
  OpenedMedia,
  Sticker,
} from '@lumen/contracts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { MediaService } from './media';
import { comments, events, media, posts, profiles, reports, stories } from './schema';

/** Lo que se retira y se devuelve pieza a pieza; una cuenta la suspende la identidad. */
const CONTENT = {
  publicacion: posts,
  comentario: comments,
  historia: stories,
  evento: events,
} as const;
const isContent = (target: ModerationTarget): target is keyof typeof CONTENT => target in CONTENT;

const none: CaseEvidence = { text: null, mediaIds: [], messages: [], told: [] };

/** Todo lo que se lee en una historia aparte de la foto. */
export const stickerText = (stickers: Sticker[]): string =>
  stickers
    .flatMap((sticker) => {
      switch (sticker.kind) {
        case 'encuesta':
          return [sticker.question, ...sticker.options];
        case 'pregunta':
          return [sticker.prompt];
        case 'enlace':
          return [sticker.url];
        case 'lugar':
          return [sticker.name];
        case 'musica':
          return [sticker.title, sticker.artist];
        case 'mencion':
          return [`@${sticker.username}`];
      }
    })
    .join('\n');

const lines = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join('\n') || null;

/**
 * Lo que Social hace con las decisiones de moderación (TRV-07): retirar y devolver publicaciones,
 * comentarios, historias y eventos, y enseñar al equipo el contenido denunciado.
 */
export class SocialModeration implements ModerationEnforcer {
  constructor(
    private readonly ctx: SocialContext,
    private readonly mediaService: MediaService,
  ) {}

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

  /** Cómo es ahora, con las fotos que enseñaba al denunciarlo aunque se hayan borrado. */
  async evidence(
    target: ModerationTarget,
    targetId: string,
    sourceIds: string[] = [],
  ): Promise<CaseEvidence> {
    const now = await this.shown(target, targetId);
    const told = await this.ctx.db
      .select({ mediaIds: reports.mediaIds })
      .from(reports)
      .where(inArray(reports.id, sourceIds));
    const mediaIds = [...now.mediaIds, ...told.flatMap((one) => one.mediaIds)];
    return { ...now, mediaIds: [...new Set(mediaIds)] };
  }

  private async shown(target: ModerationTarget, targetId: string): Promise<CaseEvidence> {
    const mediaOf = (column: typeof media.postId | typeof media.storyId) =>
      this.ctx.db
        .select({ id: media.id, alt: media.alt })
        .from(media)
        .where(eq(column, targetId))
        .orderBy(asc(media.position));
    if (target === 'publicacion') {
      const [post] = await this.ctx.db.select().from(posts).where(eq(posts.id, targetId));
      if (!post) return none;
      const shown = await mediaOf(media.postId);
      // Las descripciones también pueden ser lo denunciado: las lee el lector de pantalla.
      const text = lines(post.caption, ...shown.map((m) => m.alt)) ?? '';
      return { ...none, text, mediaIds: shown.map((m) => m.id) };
    }
    if (target === 'comentario') {
      const [comment] = await this.ctx.db.select().from(comments).where(eq(comments.id, targetId));
      return comment ? { ...none, text: comment.body } : none;
    }
    if (target === 'historia') {
      const [story] = await this.ctx.db.select().from(stories).where(eq(stories.id, targetId));
      if (!story) return none;
      const text = stickerText(story.stickers) || null;
      const shown = await mediaOf(media.storyId);
      return { ...none, text, mediaIds: shown.map((m) => m.id) };
    }
    if (target === 'evento') {
      const [event] = await this.ctx.db.select().from(events).where(eq(events.id, targetId));
      return event ? { ...none, text: lines(event.title, event.place, event.description) } : none;
    }
    return this.profile(targetId);
  }

  openEvidence(mediaId: string): Promise<OpenedMedia> {
    return this.mediaService.openAny(mediaId);
  }

  /** Lo que enseña un perfil: con qué nombre se presenta, qué cuenta de sí y su foto. */
  private async profile(accountId: string): Promise<CaseEvidence> {
    const [[account], [profile]] = await Promise.all([
      this.ctx.identity.profiles([accountId], accountId),
      this.ctx.db.select().from(profiles).where(eq(profiles.accountId, accountId)),
    ]);
    const name = account ? lines(account.displayName, `@${account.username}`) : null;
    return {
      ...none,
      text: lines(name, profile?.bio, profile?.link),
      mediaIds: profile?.photoMediaId ? [profile.photoMediaId] : [],
    };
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

import {
  containsWord,
  EVIDENCE_DAYS,
  LumenError,
  OLD_FOLLOWER_DAYS,
  SAFETY_DEFAULTS,
  type AudienceSetting,
  type EvidenceHold,
  type RestrictedList,
  type SafetyOverview,
  type SafetySettings,
  type SafetyUpdate,
  type SocialReport,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  type SQL,
} from 'drizzle-orm';
import { AccountList } from './account-list';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { noneOf, orGone } from './queries';
import {
  eventGuests,
  events,
  follows,
  media,
  mutes,
  notInterested,
  posts,
  profiles,
  reports,
  restricted,
  safety,
} from './schema';
import type { Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** Con «Estándar», lo denunciado por tres cuentas distintas sale de Explorar y Reels (SOC-36). */
const SENSITIVE_REPORTS = 3;

type SafetyRow = typeof safety.$inferSelect;

function settingsOf(row: SafetyRow | undefined): SafetySettings {
  if (!row) return SAFETY_DEFAULTS;
  const { hiddenWords, comments, tags, reposts, sensitive, hideLikeCounts } = row;
  return { hiddenWords, comments, tags, reposts, sensitive, hideLikeCounts };
}

type AudienceField = 'comments' | 'tags' | 'reposts';

/**
 * Controles de seguridad (SOC-24): palabras ocultas, restringir, limitar interacciones, quién
 * puede comentar, etiquetarte o repostear, denuncias y contenido sensible (SOC-36).
 */
export class SafetyService {
  private readonly restrictions: AccountList;
  /** Cuentas silenciadas: se siguen sin que lo suyo salga en el feed ni en las historias. */
  readonly mutes: AccountList;

  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
    private readonly visibility: Visibility,
  ) {
    this.restrictions = new AccountList(ctx, follows, restricted);
    this.mutes = new AccountList(ctx, follows, mutes);
  }

  async overview(accountId: string): Promise<SafetyOverview> {
    const row = await this.row(accountId);
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(restricted)
      .where(eq(restricted.ownerId, accountId));
    return {
      settings: settingsOf(row),
      restricted: total?.n ?? 0,
      limitUntil: this.limitActive(row) ? row!.limitUntil!.toISOString() : null,
    };
  }

  async update(accountId: string, change: SafetyUpdate): Promise<SafetyOverview> {
    await this.upsert(accountId, change);
    return this.overview(accountId);
  }

  /** Activa «Limitar interacciones» unos días, o lo quita con null. */
  async limit(accountId: string, days: number | null): Promise<SafetyOverview> {
    const now = this.ctx.clock.now();
    await this.upsert(accountId, {
      limitUntil: days ? new Date(now.getTime() + days * DAY_MS) : null,
    });
    return this.overview(accountId);
  }

  async settings(accountId: string): Promise<SafetySettings> {
    return settingsOf(await this.row(accountId));
  }

  /** Lo que la dueña permite a otra cuenta: todos, solo quien la sigue o nadie. */
  async allows(ownerId: string, actorId: string, field: AudienceField): Promise<boolean> {
    if (ownerId === actorId) return true;
    return this.audienceIncludes((await this.settings(ownerId))[field], ownerId, actorId);
  }

  /** Comentar respeta «Quién puede comentar» y «Limitar interacciones». */
  async assertCanComment(authorId: string, commenterId: string): Promise<void> {
    if (authorId === commenterId) return;
    const row = await this.row(authorId);
    const allowed =
      (await this.audienceIncludes(settingsOf(row).comments, authorId, commenterId)) &&
      (!this.limitActive(row) || (await this.oldFollower(authorId, commenterId)));
    if (!allowed) throw new LumenError('FORBIDDEN');
  }

  /** Comentario de una cuenta restringida o con una palabra oculta de la autora. */
  async hidesComment(authorId: string, commenterId: string, body: string): Promise<boolean> {
    if (authorId === commenterId) return false;
    if (await this.isRestricted(authorId, commenterId)) return true;
    const { hiddenWords } = await this.settings(authorId);
    return containsWord(body, hiddenWords);
  }

  restrict(ownerId: string, accountId: string, on: boolean): Promise<void> {
    return this.restrictions.set(ownerId, accountId, on);
  }

  restrictedList(ownerId: string): Promise<RestrictedList> {
    return this.restrictions.list(ownerId);
  }

  restrictedIds(ownerId: string): Promise<string[]> {
    return this.restrictions.ids(ownerId);
  }

  /**
   * Guarda la denuncia para moderación. Solo se denuncia lo que se puede ver, y una vez. Devuelve
   * también la cuenta denunciada, para abrir el caso en la cola común (TRV-22).
   */
  async report(
    reporterId: string,
    input: SocialReport,
  ): Promise<{ id: string; accountId: string }> {
    const accountId = await this.reportedAccount(reporterId, input);
    if (accountId === reporterId) throw new LumenError('VALIDATION_FAILED');
    const id = uuidv7();
    const [created] = await this.ctx.db
      .insert(reports)
      .values({
        ...{ id, reporterId, accountId, ...input },
        mediaIds: await this.shownIn(input),
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing()
      .returning({ id: reports.id });
    if (created) return { id: created.id, accountId };
    const [existing] = await this.ctx.db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, reporterId),
          eq(reports.kind, input.kind),
          eq(reports.targetId, input.targetId),
        ),
      );
    return { id: existing!.id, accountId };
  }

  /**
   * Lo que se le puede recomendar a quien mira: ni lo que ha denunciado, ni lo que ha dicho que no
   * le interesa, ni lo de quien ha silenciado.
   */
  async recommendable(viewerId: string): Promise<SQL> {
    const reported = this.ctx.db
      .select({ id: reports.targetId })
      .from(reports)
      .where(and(eq(reports.kind, 'publicacion'), eq(reports.reporterId, viewerId)));
    const dismissed = this.ctx.db
      .select({ id: notInterested.postId })
      .from(notInterested)
      .where(eq(notInterested.accountId, viewerId));
    return and(
      notInArray(posts.id, reported),
      notInArray(posts.id, dismissed),
      await this.unmuted(viewerId),
    )!;
  }

  /** Publicaciones de cuentas que quien mira no ha silenciado. */
  async unmuted(viewerId: string): Promise<SQL> {
    return noneOf(posts.authorId, await this.mutes.ids(viewerId));
  }

  async forgetNotInterested(accountId: string): Promise<void> {
    await this.ctx.db.delete(notInterested).where(eq(notInterested.accountId, accountId));
  }

  /** «No me interesa»: esa publicación no se le vuelve a recomendar. Se puede deshacer. */
  async setNotInterested(accountId: string, postId: string, on: boolean): Promise<void> {
    if (!on) {
      await this.ctx.db
        .delete(notInterested)
        .where(and(eq(notInterested.accountId, accountId), eq(notInterested.postId, postId)));
      return;
    }
    await this.visibility.post(accountId, postId);
    await this.ctx.db
      .insert(notInterested)
      .values({ accountId, postId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing()
      .catch(orGone);
  }

  /**
   * Publicaciones fuera de Explorar y Reels según el nivel de contenido sensible: «Menos» quita
   * todo lo denunciado; «Estándar», lo denunciado varias veces; «Más», nada. No cuentan las
   * denuncias de lo que moderación ya revisó y devolvió.
   */
  async sensitiveFilter(viewerId: string): Promise<SQL> {
    const { sensitive } = await this.settings(viewerId);
    const mine = await this.recommendable(viewerId);
    if (sensitive === 'mas') return mine;
    const reported = this.ctx.db
      .select({ id: reports.targetId })
      .from(reports)
      .where(
        and(
          eq(reports.kind, 'publicacion'),
          isNull(reports.dismissedAt),
          isNotNull(reports.reporterId),
        ),
      )
      .groupBy(reports.targetId)
      .having(gte(count(), sensitive === 'menos' ? 1 : SENSITIVE_REPORTS));
    return and(mine, notInArray(posts.id, reported))!;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(safety).where(eq(safety.accountId, accountId));
    await this.restrictions.remove(accountId);
    await this.mutes.remove(accountId);
    await this.forgetNotInterested(accountId);
    // No queda quién denunció ni por qué, pero sí la foto que vio, hasta que se decida.
    const own = eq(reports.reporterId, accountId);
    await this.ctx.db.delete(reports).where(and(own, eq(reports.mediaIds, [])));
    await this.ctx.db.update(reports).set({ reporterId: null }).where(own);
  }

  /** Suelta las fotos denunciadas que ya no hacen falta: si no las usa nadie, se borran. */
  async purgeExpired(holding: EvidenceHold): Promise<void> {
    const before = new Date(this.ctx.clock.now().getTime() - EVIDENCE_DAYS * DAY_MS);
    const old = await this.ctx.db
      .select({ id: reports.id })
      .from(reports)
      .where(and(lt(reports.createdAt, before), ne(reports.mediaIds, [])));
    const ids = old.map(({ id }) => id);
    const held = await holding(ids);
    const over = inArray(
      reports.id,
      ids.filter((id) => !held.has(id)),
    );
    await this.ctx.db.delete(reports).where(and(over, isNull(reports.reporterId)));
    await this.ctx.db.update(reports).set({ mediaIds: [] }).where(over);
  }

  /** Las fotos y vídeos de lo que se denuncia, para que borrarlo no deje el caso sin pruebas. */
  private async shownIn({ kind, targetId }: SocialReport): Promise<string[]> {
    if (kind === 'cuenta') {
      const [profile] = await this.ctx.db
        .select({ photo: profiles.photoMediaId })
        .from(profiles)
        .where(eq(profiles.accountId, targetId));
      return profile?.photo ? [profile.photo] : [];
    }
    if (kind !== 'publicacion' && kind !== 'historia') return [];
    const place = kind === 'publicacion' ? media.postId : media.storyId;
    const rows = await this.ctx.db.select({ id: media.id }).from(media).where(eq(place, targetId));
    return rows.map(({ id }) => id);
  }

  /** Al bloquear: ninguna de las dos sigue en las listas de la otra (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    await this.restrictions.remove(a, b);
    await this.mutes.remove(a, b);
  }

  private async audienceIncludes(
    setting: AudienceSetting,
    ownerId: string,
    actorId: string,
  ): Promise<boolean> {
    if (setting === 'todos') return true;
    if (setting === 'nadie') return false;
    return (await this.follows.state(actorId, ownerId)) === 'following';
  }

  private async row(accountId: string): Promise<SafetyRow | undefined> {
    const [row] = await this.ctx.db.select().from(safety).where(eq(safety.accountId, accountId));
    return row;
  }

  private limitActive(row: SafetyRow | undefined): boolean {
    return !!row?.limitUntil && row.limitUntil > this.ctx.clock.now();
  }

  private async oldFollower(accountId: string, followerId: string): Promise<boolean> {
    const since = new Date(this.ctx.clock.now().getTime() - OLD_FOLLOWER_DAYS * DAY_MS);
    const [row] = await this.ctx.db
      .select({ id: follows.followerId })
      .from(follows)
      .where(
        and(
          eq(follows.followerId, followerId),
          eq(follows.followeeId, accountId),
          eq(follows.status, 'following'),
          lt(follows.createdAt, since),
        ),
      );
    return !!row;
  }

  private async isRestricted(ownerId: string, accountId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ id: restricted.accountId })
      .from(restricted)
      .where(and(eq(restricted.ownerId, ownerId), eq(restricted.accountId, accountId)));
    return !!row;
  }

  /** Cuentas que la dueña ha restringido: ni comentan a la vista ni le llegan sus avisos. */
  private async reportedAccount(reporterId: string, input: SocialReport): Promise<string> {
    switch (input.kind) {
      case 'cuenta':
        return (await this.follows.visible(reporterId, input.targetId)).accountId;
      case 'publicacion':
        return (await this.visibility.post(reporterId, input.targetId)).authorId;
      case 'historia':
        return (await this.visibility.story(reporterId, input.targetId)).authorId;
      case 'evento':
        return this.invitedBy(reporterId, input.targetId);
      case 'comentario':
        return (await this.visibility.comment(reporterId, input.targetId)).authorId;
    }
  }

  /** Quién organiza un evento al que está invitada; de otro no se sabe ni que existe. */
  private async invitedBy(guestId: string, eventId: string): Promise<string> {
    const [event] = await this.ctx.db
      .select({ hostId: events.hostId })
      .from(eventGuests)
      .innerJoin(events, eq(events.id, eventGuests.eventId))
      .where(
        and(
          eq(eventGuests.eventId, eventId),
          eq(eventGuests.accountId, guestId),
          isNull(events.removedAt),
        ),
      );
    if (!event) throw new LumenError('NOT_FOUND');
    return event.hostId;
  }

  private async upsert(
    accountId: string,
    values: Partial<typeof safety.$inferInsert>,
  ): Promise<void> {
    const set = { ...values, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(safety)
      .values({ accountId, ...set })
      .onConflictDoUpdate({ target: safety.accountId, set });
  }
}

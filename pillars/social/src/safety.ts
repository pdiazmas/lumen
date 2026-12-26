import {
  containsWord,
  LumenError,
  OLD_FOLLOWER_DAYS,
  RESTRICTED_MAX,
  SAFETY_DEFAULTS,
  type AudienceSetting,
  type RestrictedList,
  type SafetyOverview,
  type SafetySettings,
  type SafetyUpdate,
  type SocialReport,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, gte, isNull, lt, notInArray, or, type SQL } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { eventGuests, events, follows, posts, reports, restricted, safety } from './schema';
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
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
    private readonly visibility: Visibility,
  ) {}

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

  async restrict(ownerId: string, accountId: string, on: boolean): Promise<void> {
    if (ownerId === accountId) throw new LumenError('VALIDATION_FAILED');
    const mine = and(eq(restricted.ownerId, ownerId), eq(restricted.accountId, accountId));
    if (!on) {
      await this.ctx.db.delete(restricted).where(mine);
      return;
    }
    await this.follows.visible(ownerId, accountId);
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(restricted)
      .where(eq(restricted.ownerId, ownerId));
    if ((total?.n ?? 0) >= RESTRICTED_MAX) throw new LumenError('VALIDATION_FAILED');
    await this.ctx.db
      .insert(restricted)
      .values({ ownerId, accountId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async restrictedList(ownerId: string): Promise<RestrictedList> {
    const rows = await this.ctx.db
      .select({ id: restricted.accountId })
      .from(restricted)
      .where(eq(restricted.ownerId, ownerId))
      .orderBy(desc(restricted.createdAt));
    return {
      accounts: await socialCards(
        this.ctx,
        rows.map((r) => r.id),
      ),
    };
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
      .values({ id, reporterId, accountId, ...input, createdAt: this.ctx.clock.now() })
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

  /** Publicaciones que quien mira no ha denunciado: lo denunciado no le vuelve a salir. */
  notReportedBy(viewerId: string): SQL {
    return notInArray(
      posts.id,
      this.ctx.db
        .select({ id: reports.targetId })
        .from(reports)
        .where(and(eq(reports.kind, 'publicacion'), eq(reports.reporterId, viewerId))),
    );
  }

  /**
   * Publicaciones fuera de Explorar y Reels según el nivel de contenido sensible: «Menos» quita
   * todo lo denunciado; «Estándar», lo denunciado varias veces; «Más», nada. No cuentan las
   * denuncias de lo que moderación ya revisó y devolvió.
   */
  async sensitiveFilter(viewerId: string): Promise<SQL> {
    const { sensitive } = await this.settings(viewerId);
    const mine = this.notReportedBy(viewerId);
    if (sensitive === 'mas') return mine;
    const reported = this.ctx.db
      .select({ id: reports.targetId })
      .from(reports)
      .where(and(eq(reports.kind, 'publicacion'), isNull(reports.dismissedAt)))
      .groupBy(reports.targetId)
      .having(gte(count(), sensitive === 'menos' ? 1 : SENSITIVE_REPORTS));
    return and(mine, notInArray(posts.id, reported))!;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(safety).where(eq(safety.accountId, accountId));
    await this.removeRestrictions(accountId);
    await this.ctx.db.delete(reports).where(eq(reports.reporterId, accountId));
  }

  async removeRestrictions(a: string, b?: string): Promise<void> {
    const pair = (x: string, y?: string) =>
      and(eq(restricted.ownerId, x), y ? eq(restricted.accountId, y) : undefined);
    const where = b ? or(pair(a, b), pair(b, a)) : or(pair(a), eq(restricted.accountId, a));
    await this.ctx.db.delete(restricted).where(where);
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
  async restrictedIds(ownerId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: restricted.accountId })
      .from(restricted)
      .where(eq(restricted.ownerId, ownerId));
    return rows.map((r) => r.id);
  }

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

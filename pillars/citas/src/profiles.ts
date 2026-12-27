import {
  ageOn,
  DATING_AGE_MIN,
  DATING_ANSWERS_MAX,
  DATING_CONSENT_VERSION,
  DATING_PHOTOS_MAX,
  datingName,
  LumenError,
  type AnswerInput,
  type DatingAnswer,
  type DatingProfile,
  type DatingProfileInput,
  type DatingStatus,
  type DatingVisibility,
  type LocationUpdate,
  type ModeSource,
  type PublicProfile,
  type StaffDating,
} from '@lumen/contracts';
import {
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { coarse, fits, isOnlyFriends, isoDay, widest, withoutIntentions } from './compatibility';
import type { CitasContext, CitasDb } from './context';
import type { HiddenService } from './hidden';
import { toDatingMedia, type CitasMediaService, type MediaRow } from './media';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import {
  endLikes,
  involving,
  isMutual,
  part,
  recentlyEnded,
  relationBetween,
  theirs,
} from './relations';
import {
  endedMatches,
  passes,
  likes,
  preferences,
  profiles,
  removals,
  type SensitiveProfile,
  type StoredAnswer,
} from './schema';
import { sealJson, unsealJson } from './sealing';
import { FIXED_MS, type Former, type TraceService } from './traces';

type StoredProfile = typeof profiles.$inferSelect;
/** Perfil con el género y la intención ya descifrados, y si lo ha retirado moderación. */
export type ProfileRow = Omit<StoredProfile, 'sensitive'> & SensitiveProfile;
/** El último perfil de una tanda, para seguir desde él. */
export type PageEnd = Pick<StoredProfile, 'updatedAt' | 'accountId'>;
/** Un perfil con la cuenta de su dueño: lo que hace falta para enseñarlo. */
export interface VisibleProfile {
  account: PublicProfile;
  row: ProfileRow;
}

/** Cómo se enseña un perfil: a su dueña, a su match o a alguien que aún no la conoce. */
type ShownAs = 'propio' | 'match' | 'desconocido';

/**
 * Sin match no se dice qué cuenta de LUMEN hay detrás: solo el nombre de pila y el id del perfil, que
 * no sirve fuera de Citas.
 */
const anonymous = (account: PublicProfile, row: ProfileRow): PublicProfile => ({
  accountId: row.id,
  username: '',
  displayName: datingName(account.displayName),
  verified: account.verified,
});

const formerOf = ({ birthDate, gender, genderChangedAt }: ProfileRow): Former => ({
  birthDate,
  gender,
  genderChangedAt: genderChangedAt?.toISOString() ?? null,
});

const purpose = (accountId: string) => `citas.profile:${accountId}`;

const OLDEST = 120;
const IDS_AT_ONCE = 10_000;
/** Cada cuánto cambia como mucho la ubicación que cuenta para los demás. */
const SHOWN_MS = 24 * 3600_000;
const NOWHERE = { lat: null, lon: null, shownLat: null, shownLon: null, shownAt: null };

/** Fotos y notas de voz que usa un perfil. */
export const mediaInUse = (row: Pick<ProfileRow, 'photoIds' | 'answers'>) => [
  ...row.photoIds,
  ...row.answers.flatMap((a) => (a.mediaId ? [a.mediaId] : [])),
];

/** Lo que revisa moderación de un perfil: todo lo que escribe la persona y sus fotos y audios. */
export const reviewable = (row: ProfileRow) => ({
  text: [row.job, row.city, row.opener, ...row.answers.map((a) => a.text)]
    .filter(Boolean)
    .join('\n'),
  mediaIds: mediaInUse(row),
});

const toStored = (a: AnswerInput): StoredAnswer =>
  a.kind === 'texto'
    ? { prompt: a.prompt, kind: a.kind, text: a.text, mediaId: null }
    : { prompt: a.prompt, kind: a.kind, text: null, mediaId: a.mediaId };

const CONTENT = [
  'gender',
  'intention',
  'job',
  'city',
  'photoIds',
  'answers',
  'opener',
] as const satisfies (keyof ProfileRow)[];
type ProfileContent = Pick<ProfileRow, (typeof CONTENT)[number]>;

/** Guardar el perfil tal como estaba no cuenta como cambio. */
const sameContent = (next: ProfileContent, row: ProfileContent) =>
  CONTENT.every((key) => isDeepStrictEqual(next[key], row[key]));

/** Fotos, respuestas, trabajo y ciudad: lo que falta para llegar al 100 % (m-cit-mi-perfil). */
function completeness(row: ProfileRow): number {
  const photos = (Math.min(row.photoIds.length, DATING_PHOTOS_MAX) / DATING_PHOTOS_MAX) * 40;
  const answers = (row.answers.length / DATING_ANSWERS_MAX) * 30;
  return Math.round(photos + answers + (row.job ? 15 : 0) + (row.city ? 15 : 0));
}

/** Perfil de Citas con preguntas e intenciones, solo para identidades verificadas (CIT-01–03). */
export class ProfileService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly media: CitasMediaService,
    private readonly preferences: PreferencesService,
    private readonly plans: PlanService,
    private readonly hidden: HiddenService,
    private readonly traces: TraceService,
  ) {}

  async status(accountId: string): Promise<DatingStatus> {
    // Antes de rellenar nada: a quien vuelve con el perfil retirado se le dice al entrar.
    await this.rejoin(accountId);
    const former = await this.traces.former(accountId);
    const removal = await this.removal(accountId);
    const [[account], [seen], row] = await Promise.all([
      this.ctx.identity.profiles([accountId], accountId),
      this.ctx.identity.profiles([accountId]),
      this.row(accountId),
    ]);
    const profile = account && row ? await this.present(account, row, 'propio') : null;
    return {
      verified: account?.verified ?? false,
      removed: !!removal,
      removedBefore: !!removal?.until,
      profile,
      preferences: await this.preferences.get(accountId, profile?.age ?? null),
      visibility: { paused: row?.paused ?? false, incognito: row?.incognito ?? false },
      located: row?.lat != null,
      restricted: !!account && !seen,
      former: !row && former ? { birthDate: former.birthDate, gender: former.gender } : null,
      ...(await this.plans.current(accountId).then(({ plan, fromPlus, own }) => ({
        plan,
        planFromPlus: fromPlus,
        ownPlan: own,
      }))),
    };
  }

  /**
   * El modo Citas de Modos y privacidad (NUC-09, NUC-10): apagarlo es pausar el perfil, y no dar la
   * ubicación borra la guardada. Compartirla se hace desde Citas, que es quien la pide al móvil.
   */
  readonly mode: ModeSource = {
    read: async (accountId) => {
      const row = await this.row(accountId);
      const location = row?.lat == null ? 'nobody' : 'approximate';
      return row ? { enabled: !row.paused, location } : { location };
    },
    write: async (accountId, { enabled, location }) => {
      if (location === 'approximate') throw new LumenError('VALIDATION_FAILED');
      if (!(await this.row(accountId))) return;
      if (enabled !== undefined) await this.update(accountId, { paused: !enabled });
      if (location) await this.update(accountId, NOWHERE);
    },
  };

  /** Pausar el perfil o pasar a incógnito (CIT-28). */
  setVisibility(accountId: string, visibility: DatingVisibility): Promise<void> {
    return this.update(accountId, visibility);
  }

  /**
   * Crea o cambia el perfil propio. Sin identidad verificada no se puede (CIT-03), y para crearlo
   * hace falta el consentimiento explícito para los datos sensibles (RGPD art. 9.2.a). Con
   * `preferences`, se guardan a la vez: el perfil nunca se enseña a quien se acaba de excluir.
   */
  async save(accountId: string, input: DatingProfileInput): Promise<DatingProfile> {
    const account = await this.account(accountId);
    if (!account?.verified) throw new LumenError('FORBIDDEN');
    const age = ageOn(input.birthDate, this.ctx.clock.now());
    if (age < DATING_AGE_MIN || age > OLDEST) throw new LumenError('VALIDATION_FAILED');
    await this.rejoin(accountId);
    await this.assertActive(accountId);
    const now = this.ctx.clock.now();
    const { photoIds, birthDate, gender, intention, job, city, opener } = input;
    const answers = input.answers.map(toStored);
    const content = { gender, intention, job, city, photoIds, answers, opener };
    const values = {
      sensitive: sealJson<SensitiveProfile>(this.ctx.keys.field, purpose(accountId), {
        gender,
        intention,
      }),
      job,
      city,
      photoIds,
      answers,
      opener,
      updatedAt: now,
    };
    const { row, before } = await this.ctx.db.transaction(async (tx) => {
      const [stored] = await tx
        .select()
        .from(profiles)
        .where(eq(profiles.accountId, accountId))
        .for('update');
      // Con el perfil bloqueado: otro cambio a la vez no puede borrar estas fotos.
      await this.checkMedia(tx, accountId, content, stored);
      if (input.preferences) await this.preferences.set(accountId, input.preferences, tx);
      if (!stored) {
        if (!input.sensitiveConsent) throw new LumenError('VALIDATION_FAILED');
        const former = await this.traces.former(accountId, tx);
        if (former && (former.birthDate !== birthDate || former.gender !== gender))
          throw new LumenError('VALIDATION_FAILED');
        const [created] = await tx
          .insert(profiles)
          .values({
            accountId,
            birthDate,
            ...values,
            genderChangedAt: former?.genderChangedAt ? new Date(former.genderChangedAt) : null,
            seenOn: isoDay(now),
            consentedAt: now,
            consentVersion: DATING_CONSENT_VERSION,
            createdAt: now,
          })
          // Dos altas a la vez: vale la última, como en cualquier otro cambio.
          .onConflictDoUpdate({ target: profiles.accountId, set: values })
          .returning();
        return { row: this.open(created!), before: null };
      }
      const current = this.open(stored);
      // La edad decide quién ve a quién: se fija al crear el perfil y ya no se cambia.
      if (birthDate !== current.birthDate) throw new LumenError('VALIDATION_FAILED');
      // Guardar sin cambios no adelanta el perfil en Descubrir.
      if (sameContent(content, current)) return { row: current, before: null };
      const regendered = gender !== current.gender;
      if (regendered) this.assertGenderFree(current);
      const [changed] = await tx
        .update(profiles)
        .set({ ...values, ...(regendered && { genderChangedAt: now }) })
        .where(eq(profiles.accountId, accountId))
        .returning();
      return { row: this.open(changed!), before: current };
    });
    if (before) {
      this.media.removeUnused(accountId, mediaInUse(before));
      if (before.intention !== row.intention && !input.preferences)
        await this.dropFriendsOnly(accountId, before);
    }
    return this.present(account, row, 'propio');
  }

  /**
   * «Solo quien busca amistad» no necesita plan mientras se busca amistad. Al buscar otra cosa se quita:
   * si no, volvería solo meses después, al comprar uno.
   */
  private async dropFriendsOnly(accountId: string, before: ProfileRow): Promise<void> {
    const wanted = await this.preferences.stored(accountId);
    if (!wanted || !isOnlyFriends(before, wanted)) return;
    if ((await this.plans.perks(accountId)).filters) return;
    await this.preferences.set(accountId, withoutIntentions(wanted));
  }

  /**
   * Quien borró su cuenta y vuelve con el mismo contacto sigue separado de quien le denunció, le
   * bloqueó o deshizo el match, y con su retirada: irse no puede servir para volver a escribirles.
   */
  private async rejoin(accountId: string): Promise<void> {
    const { identity, clock } = this.ctx;
    const contacts = (await identity.contactDigests([accountId])).get(accountId) ?? [];
    await this.traces.comeBack(contacts, async (tx, { removedUntil, separated, former }) => {
      const now = clock.now();
      const [here, returned] = await Promise.all([
        identity.anyProfiles(separated.map((other) => other.accountId)),
        identity.accountsByDigests(separated.flatMap((other) => other.contacts)),
      ]);
      const alive = new Set(here.map((other) => other.accountId));
      const pending = separated.filter(
        (other) =>
          !alive.has(other.accountId) && !other.contacts.some((digest) => returned.has(digest)),
      );
      const others = new Set([...alive, ...returned.values()]);
      others.delete(accountId);
      await part(tx, accountId, [...others], now);
      if (removedUntil && new Date(removedUntil) > now)
        await tx
          .insert(removals)
          .values({ accountId, removedAt: now, until: new Date(removedUntil) })
          .onConflictDoNothing();
      if (former && !(await this.row(accountId, tx)))
        await this.traces.leaveProfile(tx, accountId, former);
      return pending;
    });
  }

  /** El género decide quién ve a quién: se corrige, pero no se cambia cada día. */
  private assertGenderFree({ genderChangedAt }: ProfileRow): void {
    if (!genderChangedAt) return;
    const left = genderChangedAt.getTime() + FIXED_MS - this.ctx.clock.now().getTime();
    if (left > 0)
      throw new LumenError('RATE_LIMITED', undefined, undefined, Math.ceil(left / 1000));
  }

  /**
   * La cuenta detrás de un id: el de un perfil, o el de la propia cuenta cuando ya se conoce (es la
   * suya o hay match). Con el id de una cuenta cualquiera no se averigua nada.
   */
  async accountOf(viewerId: string, id: string): Promise<string | null> {
    if (id === viewerId) return id;
    const { db } = this.ctx;
    const [[profile], [match]] = await Promise.all([
      db.select({ accountId: profiles.accountId }).from(profiles).where(eq(profiles.id, id)),
      db
        .select({ id: likes.targetId })
        .from(likes)
        .innerJoin(theirs, isMutual)
        .where(and(eq(likes.likerId, viewerId), eq(likes.targetId, id))),
    ]);
    return profile?.accountId ?? match?.id ?? null;
  }

  /**
   * A quién se puede denunciar con un id: además, a quien fue match hace poco (CIT-24). Solo aquí:
   * para lo demás, ese id diría si quien borró su perfil ha vuelto.
   */
  async reportable(viewerId: string, id: string): Promise<string | null> {
    const known = await this.accountOf(viewerId, id);
    if (known) return known;
    const [ended] = await this.ctx.db
      .select({ id: endedMatches.otherId })
      .from(endedMatches)
      .where(and(recentlyEnded(viewerId, this.ctx.clock.now()), eq(endedMatches.otherId, id)));
    return ended?.id ?? null;
  }

  /** El id de perfil de cada cuenta que tiene uno. */
  async idsOf(accountIds: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    // Por partes: una consulta no admite más de 65.535 valores.
    for (let from = 0; from < accountIds.length; from += IDS_AT_ONCE) {
      const rows = await this.ctx.db
        .select({ id: profiles.id, accountId: profiles.accountId })
        .from(profiles)
        .where(inArray(profiles.accountId, accountIds.slice(from, from + IDS_AT_ONCE)));
      for (const { id, accountId } of rows) found.set(accountId, id);
    }
    return found;
  }

  /** La cuenta de alguien con quien se puede hacer algo; si el id no lleva a nadie, no existe. */
  async knownAccount(viewerId: string, id: string): Promise<string> {
    const accountId = await this.accountOf(viewerId, id);
    if (!accountId) throw new LumenError('NOT_FOUND');
    return accountId;
  }

  /** Perfil de otra persona: solo desde un perfil de Citas propio y sin bloqueos. */
  async view(viewerId: string, id: string): Promise<DatingProfile> {
    const accountId = await this.knownAccount(viewerId, id);
    if (viewerId === accountId) {
      const own = (await this.status(viewerId)).profile;
      if (!own) throw new LumenError('NOT_FOUND');
      return own;
    }
    const visible = await this.reachable(viewerId, accountId);
    if (!visible) throw new LumenError('NOT_FOUND');
    const { liked, likedBack } = await relationBetween(this.ctx.db, viewerId, accountId);
    return this.present(visible.account, visible.row, liked && likedBack ? 'match' : 'desconocido');
  }

  /**
   * Perfil que se puede abrir: el de un match siempre (CIT-28); si no, el que saldría en Descubrir o
   * el de alguien con un «me gusta» de por medio. Tras deshacer un match o denunciar ya no se abre,
   * y quien está en incógnito solo se enseña a quien le ha gustado. Tener el id de una cuenta (de
   * Social, por ejemplo) no basta para saber si usa Citas.
   */
  async reachable(viewerId: string, accountId: string): Promise<VisibleProfile | null> {
    const visible = await this.visibleTo(viewerId, accountId);
    if (!visible) return null;
    const { viewer, account, row } = visible;
    const { liked, likedBack, separated } = await relationBetween(this.ctx.db, viewerId, accountId);
    if (separated) return null;
    if (liked && likedBack) return { account, row };
    if (await this.hidden.isApart(viewerId, accountId)) return null;
    if (row.incognito && !likedBack) return null;
    if (liked || likedBack) return { account, row };
    if (row.paused || viewer.paused) return null;
    return (await this.compatible(viewer, row)) ? { account, row } : null;
  }

  /**
   * Las dos encajan: `viewer` con lo que pide la otra y la otra con lo que pide `viewer`. La distancia
   * no cuenta: si abrir un perfil dependiera de ella, moviéndose se sabría dónde está la otra persona.
   */
  private async compatible(viewer: ProfileRow, other: ProfileRow): Promise<boolean> {
    const today = this.ctx.clock.now();
    const ages = new Map([viewer, other].map((p) => [p.accountId, ageOn(p.birthDate, today)]));
    const wanted = await this.preferences.many(ages);
    const mine = withoutIntentions(wanted.get(viewer.accountId)!);
    const theirs = withoutIntentions(wanted.get(other.accountId)!);
    return fits(widest(mine), other, today, null) && fits(widest(theirs), viewer, today, null);
  }

  /**
   * Quién puede abrir una foto o nota de voz: quien puede ver el perfil que la lleva. Una que ya no
   * está en él solo la abre su dueña, y si se guarda por una denuncia, nadie más que moderación.
   */
  canSeeMedia(viewerId: string) {
    return async ({ id, ownerId, heldUntil }: MediaRow): Promise<boolean> => {
      const row = await this.row(ownerId);
      const shown = !!row && mediaInUse(row).includes(id);
      if (ownerId === viewerId) return shown || !heldUntil;
      return shown && (await this.reachable(viewerId, ownerId)) !== null;
    };
  }

  /** Guarda solo la casilla de la cuadrícula en la que cae la ubicación: nunca se devuelve. */
  async locate(accountId: string, location: LocationUpdate): Promise<void> {
    const now = this.ctx.clock.now();
    const place = coarse(location);
    const [row] = await this.ctx.db
      .select({ shownAt: profiles.shownAt })
      .from(profiles)
      .where(eq(profiles.accountId, accountId));
    const fresh = row?.shownAt && now.getTime() - row.shownAt.getTime() < SHOWN_MS;
    await this.update(accountId, {
      ...place,
      ...(fresh ? {} : { shownLat: place.lat, shownLon: place.lon, shownAt: now }),
    });
  }

  private async update(
    accountId: string,
    values: Partial<Omit<StoredProfile, 'sensitive'>>,
  ): Promise<void> {
    const [row] = await this.ctx.db
      .update(profiles)
      .set(values)
      .where(eq(profiles.accountId, accountId))
      .returning({ id: profiles.accountId });
    if (!row) throw new LumenError('NOT_FOUND');
  }

  async assertExists(accountId: string): Promise<void> {
    if (!(await this.row(accountId))) throw new LumenError('NOT_FOUND');
  }

  /** Con el perfil retirado por moderación no se hace nada en Citas; sin perfil aún, sí (crearlo). */
  async assertActive(accountId: string): Promise<void> {
    if (await this.isRemoved(accountId)) throw new LumenError('FORBIDDEN');
  }

  /** La retirada es de la cuenta: sigue aunque borre el perfil. */
  private async isRemoved(accountId: string): Promise<boolean> {
    return !!(await this.removal(accountId));
  }

  private async removal(accountId: string) {
    const [found] = await this.ctx.db
      .select()
      .from(removals)
      .where(eq(removals.accountId, accountId));
    return found;
  }

  /** Las retiradas que venían de una cuenta anterior y ya han pasado su plazo. */
  async purgeExpired(): Promise<void> {
    await this.ctx.db.delete(removals).where(lt(removals.until, this.ctx.clock.now()));
  }

  /**
   * Borrar el perfil propio, con sus likes y descartes: quien vuelve empieza de cero, sin matches de
   * antes. Se quedan las separaciones (match deshecho o denuncia), a quién se oculta y el plan. Uno
   * retirado por moderación también se borra, pero la retirada sigue: es de la cuenta.
   */
  async remove(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const row = await this.row(accountId, tx);
      if (row) await this.traces.leaveProfile(tx, accountId, formerOf(row));
      await tx.delete(profiles).where(eq(profiles.accountId, accountId));
      await endLikes(tx, involving(accountId), this.ctx.clock.now());
      await tx
        .delete(passes)
        .where(and(eq(passes.passerId, accountId), eq(passes.separated, false)));
    });
    await this.preferences.purge(accountId);
    this.media.removeUnused(accountId);
  }

  /** Antes de borrar la cuenta: lo que hace falta recordar por si vuelve (ver `rejoin`). */
  async depart(accountId: string): Promise<void> {
    const parted = await this.ctx.db
      .select({ id: passes.targetId })
      .from(passes)
      .where(and(eq(passes.passerId, accountId), eq(passes.separated, true)));
    const blocked = await this.ctx.identity.blockedIds(accountId);
    const others = [...new Set([...parted.map(({ id }) => id), ...blocked])];
    const contacts = await this.ctx.identity.contactDigests([accountId, ...others]);
    const [row, removal] = await Promise.all([
      // Un perfil que no se puede descifrar no impide borrar la cuenta.
      this.row(accountId).catch(() => undefined),
      this.removal(accountId),
    ]);
    const until = removal && (removal.until ?? this.traces.departedUntil());
    await this.traces.leaveAccount(contacts.get(accountId) ?? [], {
      removedUntil: until?.toISOString() ?? null,
      separated: others.map((id) => ({ accountId: id, contacts: contacts.get(id) ?? [] })),
      former: row ? formerOf(row) : await this.traces.former(accountId),
    });
  }

  /** El estado propio al abrir Citas. */
  async enter(accountId: string): Promise<DatingStatus> {
    const status = await this.status(accountId);
    await this.seen(accountId);
    return status;
  }

  /** Apunta que hoy ha abierto Citas, solo el día: quien lleva un mes sin entrar no sale a nadie nuevo. */
  async seen(accountId: string): Promise<void> {
    const today = isoDay(this.ctx.clock.now());
    await this.ctx.db
      .update(profiles)
      .set({ seenOn: today })
      .where(
        and(eq(profiles.accountId, accountId), sql`${profiles.seenOn} is distinct from ${today}`),
      );
  }

  /** Lo que soporte ve de Citas: su plan y si está fuera por una cuenta anterior. */
  async forStaff(accountId: string): Promise<StaffDating> {
    const [plan, removal] = await Promise.all([
      this.plans.forStaff(accountId),
      this.removal(accountId),
    ]);
    return { plan, inheritedUntil: removal?.until?.toISOString() ?? null };
  }

  /** Levanta una retirada que venía de otra cuenta: un número de teléfono puede cambiar de manos. */
  async liftInherited(accountId: string): Promise<void> {
    const lifted = await this.ctx.db
      .delete(removals)
      .where(and(eq(removals.accountId, accountId), isNotNull(removals.until)))
      .returning();
    if (!lifted.length) throw new LumenError('CONFLICT');
  }

  /** Borra el perfil de Citas con sus fotos, notas de voz y preferencias, al borrar la cuenta. */
  async purge(accountId: string): Promise<void> {
    await this.traces.forget([accountId]);
    await this.ctx.db.delete(profiles).where(eq(profiles.accountId, accountId));
    await this.ctx.db.delete(removals).where(eq(removals.accountId, accountId));
    await this.preferences.purge(accountId);
    await this.media.purge(accountId);
  }

  /** Retira el perfil de una cuenta por decisión de moderación, o lo devuelve (TRV-07). */
  async setRemoved(accountId: string, removed: boolean) {
    const { db } = this.ctx;
    if (removed)
      await db
        .insert(removals)
        .values({ accountId, removedAt: this.ctx.clock.now() })
        // Una que venía de otra cuenta caducaba; la decidida sobre esta, no.
        .onConflictDoUpdate({ target: removals.accountId, set: { until: null } });
    else await db.delete(removals).where(eq(removals.accountId, accountId));
  }

  /**
   * Comprueba que las fotos y audios son propios, del tipo de cada sitio y sin repetir. Una quitada que
   * se guarda por una denuncia ya no existe para su dueña, como cualquier otra que se quita.
   */
  private async checkMedia(
    db: CitasDb,
    accountId: string,
    content: Pick<ProfileContent, 'photoIds' | 'answers'>,
    current: Pick<ProfileContent, 'photoIds' | 'answers'> | undefined,
  ): Promise<void> {
    const ofKind = (kind: 'foto' | 'voz') =>
      content.answers.flatMap((a) => (a.kind === kind && a.mediaId ? [a.mediaId] : []));
    const ids = mediaInUse(content);
    const kept = new Set(current ? mediaInUse(current) : []);
    const found = [
      ...(await this.media.owned(db, accountId, [...content.photoIds, ...ofKind('foto')], 'foto')),
      ...(await this.media.owned(db, accountId, ofKind('voz'), 'voz')),
    ];
    if (new Set(ids).size !== ids.length || found.some((m) => m.heldUntil && !kept.has(m.id)))
      throw new LumenError('VALIDATION_FAILED');
  }

  /** Las dos personas tienen perfil y cuenta verificada, y no hay bloqueo entre ellas. */
  async visibleTo(viewerId: string, accountId: string) {
    const [viewerAccount, account, viewer, row] = await Promise.all([
      this.account(viewerId),
      this.account(accountId),
      this.row(viewerId),
      this.row(accountId),
    ]);
    // Un perfil retirado por moderación ni se ve ni mira a nadie (SEG-63).
    if (!viewerAccount?.verified || !viewer || viewer.removedAt) return null;
    if (!account?.verified || !row || row.removedAt) return null;
    if (await this.ctx.identity.isBlockedBetween(viewerId, accountId)) return null;
    return { viewer, account, row };
  }

  /**
   * Lo mismo que `visibleTo` para muchas personas a la vez, con las mismas reglas y tres consultas
   * en total en lugar de varias por persona (listas de matches y de likes).
   */
  async visibleMany(viewerId: string, accountIds: string[]) {
    const visible = new Map<string, VisibleProfile>();
    if (!accountIds.length) return visible;
    const [accounts, rows, blocked] = await Promise.all([
      this.ctx.identity.profiles([viewerId, ...accountIds]),
      this.select().where(inArray(profiles.accountId, [viewerId, ...accountIds])),
      this.ctx.identity.blockedIds(viewerId),
    ]);
    const accountOf = new Map(accounts.map((account) => [account.accountId, account]));
    const rowOf = new Map(rows.map((row) => [row.accountId, row]));
    const mine = rowOf.get(viewerId);
    if (!accountOf.get(viewerId)?.verified || !mine || mine.removedAt) return visible;
    const apart = new Set(blocked);
    for (const id of accountIds) {
      const account = accountOf.get(id);
      const row = rowOf.get(id);
      if (!account?.verified || !row || row.removedAt || apart.has(id)) continue;
      for (const opened of this.readable([row])) visible.set(id, { account, row: opened });
    }
    return visible;
  }

  /** Presenta varios perfiles ajenos con una sola consulta de fotos y notas de voz, por cuenta. */
  async presentMany(items: VisibleProfile[], as: 'match' | 'desconocido') {
    const media = await this.media.byIds(items.flatMap(({ row }) => mediaInUse(row)));
    const shown = new Map<string, DatingProfile>();
    for (const { account, row } of items)
      shown.set(account.accountId, this.shape(account, row, as, media));
    return shown;
  }

  async account(accountId: string): Promise<PublicProfile | null> {
    const [account] = await this.ctx.identity.profiles([accountId]);
    return account ?? null;
  }

  async row(accountId: string, db: CitasDb = this.ctx.db): Promise<ProfileRow | null> {
    const [row] = await this.select(db).where(eq(profiles.accountId, accountId));
    return row ? this.open(row) : null;
  }

  /**
   * Una tanda de perfiles sin retirar, del cambiado más recientemente al más antiguo. `where` puede
   * mirar también las preferencias guardadas de cada uno. Sigue desde `after`, el último de la tanda
   * anterior: saltarse filas por número las recorre todas otra vez. Sin `last`, no quedan más.
   */
  async page(where: SQL | undefined, limit: number, after?: PageEnd) {
    const next =
      after &&
      sql`(${profiles.updatedAt}, ${profiles.accountId}) < (${after.updatedAt.toISOString()}::timestamptz, ${after.accountId}::uuid)`;
    const rows = await this.select()
      .leftJoin(preferences, eq(preferences.accountId, profiles.accountId))
      .where(and(isNull(removals.accountId), where, next))
      .orderBy(desc(profiles.updatedAt), desc(profiles.accountId))
      .limit(limit);
    const last = rows.length < limit ? undefined : rows.at(-1);
    return { rows: this.readable(rows), last };
  }

  /** Los que se pueden descifrar: uno dañado no deja sin lista a quien lo tiene cerca. */
  private readable(rows: StoredProfile[]): ProfileRow[] {
    return rows.flatMap((row) => {
      try {
        return [this.open(row)];
      } catch {
        this.ctx.warn?.('Citas: hay un perfil que no se puede descifrar');
        return [];
      }
    });
  }

  /** Perfiles con la retirada de moderación, si la hay. */
  private select(db: CitasDb = this.ctx.db) {
    return db
      .select({ ...getTableColumns(profiles), removedAt: removals.removedAt })
      .from(profiles)
      .leftJoin(removals, eq(removals.accountId, profiles.accountId))
      .$dynamic();
  }

  /** Descifra el género y la intención, ligados a la cuenta (SEC-15). */
  open({ sensitive, ...row }: StoredProfile): ProfileRow {
    return {
      ...row,
      ...unsealJson<SensitiveProfile>(this.ctx.keys.field, purpose(row.accountId), sensitive),
    };
  }

  async present(account: PublicProfile, row: ProfileRow, as: ShownAs): Promise<DatingProfile> {
    return this.shape(account, row, as, await this.media.byIds(mediaInUse(row)));
  }

  private shape(
    account: PublicProfile,
    row: ProfileRow,
    as: ShownAs,
    media: Awaited<ReturnType<CitasMediaService['byIds']>>,
  ): DatingProfile {
    const answers: DatingAnswer[] = row.answers.map((a) => {
      const item = a.mediaId ? media.get(a.mediaId) : undefined;
      return {
        prompt: a.prompt,
        kind: a.kind,
        text: a.text,
        media: item ? toDatingMedia(item) : null,
      };
    });
    const own = as === 'propio';
    return {
      ...(as === 'desconocido' ? anonymous(account, row) : account),
      age: ageOn(row.birthDate, this.ctx.clock.now()),
      birthDate: own ? row.birthDate : null,
      gender: row.gender,
      intention: row.intention,
      job: row.job,
      city: row.city,
      photos: row.photoIds,
      answers,
      opener: row.opener,
      completeness: completeness(row),
      own,
    };
  }
}

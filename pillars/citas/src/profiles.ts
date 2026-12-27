import {
  ageOn,
  DATING_AGE_MIN,
  DATING_ANSWERS_MAX,
  DATING_CONSENT_VERSION,
  DATING_PHOTOS_MAX,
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
} from '@lumen/contracts';
import { and, desc, eq, getTableColumns, inArray, isNull, type SQL } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { coarse, fits, widest, withoutIntentions } from './compatibility';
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
import { FIXED_MS, type TraceService } from './traces';

type StoredProfile = typeof profiles.$inferSelect;
/** Perfil con el género y la intención ya descifrados, y si lo ha retirado moderación. */
export type ProfileRow = Omit<StoredProfile, 'sensitive'> & SensitiveProfile;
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
  displayName: account.displayName?.trim().split(/\s+/)[0] || null,
  verified: account.verified,
});

const purpose = (accountId: string) => `citas.profile:${accountId}`;

const OLDEST = 120;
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
    const [[account], [seen], row] = await Promise.all([
      this.ctx.identity.profiles([accountId], accountId),
      this.ctx.identity.profiles([accountId]),
      this.row(accountId),
    ]);
    const profile = account && row ? await this.present(account, row, 'propio') : null;
    return {
      verified: account?.verified ?? false,
      removed: await this.isRemoved(accountId),
      profile,
      preferences: await this.preferences.get(accountId, profile?.age ?? null),
      visibility: { paused: row?.paused ?? false, incognito: row?.incognito ?? false },
      located: row?.lat != null,
      restricted: !!account && !seen,
      former: row ? null : await this.traces.former(accountId),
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
    if (before) await this.media.removeUnused(accountId, mediaInUse(before));
    return this.present(account, row, 'propio');
  }

  /**
   * Quien borró su cuenta y vuelve con el mismo contacto sigue separado de quien le denunció, le
   * bloqueó o deshizo el match, y con su retirada: irse no puede servir para volver a escribirles.
   */
  private async rejoin(accountId: string): Promise<void> {
    const contacts = await this.ctx.identity.contactDigests(accountId);
    await this.ctx.db.transaction(async (tx) => {
      const left = await this.traces.departed(tx, contacts);
      if (!left.length) return;
      const others = [...new Set(left.flatMap(({ separated }) => separated))];
      await part(tx, accountId, others, this.ctx.clock.now());
      if (left.some(({ removed }) => removed)) await this.setRemoved(accountId, true, tx);
      await this.traces.forget(contacts, tx);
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
    if (!accountIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ id: profiles.id, accountId: profiles.accountId })
      .from(profiles)
      .where(inArray(profiles.accountId, accountIds));
    return new Map(rows.map(({ id, accountId }) => [accountId, id]));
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
    return (await this.ctx.db.$count(removals, eq(removals.accountId, accountId))) > 0;
  }

  /**
   * Borrar el perfil propio, con sus likes y descartes: quien vuelve empieza de cero, sin matches de
   * antes. Se quedan las separaciones (match deshecho o denuncia), a quién se oculta y el plan. Uno
   * retirado por moderación también se borra, pero la retirada sigue: es de la cuenta.
   */
  async remove(accountId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const row = await this.row(accountId, tx);
      if (row)
        await this.traces.leaveProfile(tx, accountId, {
          birthDate: row.birthDate,
          gender: row.gender,
        });
      await tx.delete(profiles).where(eq(profiles.accountId, accountId));
      await endLikes(tx, involving(accountId), this.ctx.clock.now());
      await tx
        .delete(passes)
        .where(and(eq(passes.passerId, accountId), eq(passes.separated, false)));
    });
    await this.preferences.purge(accountId);
    await this.media.removeUnused(accountId);
  }

  /** Antes de borrar la cuenta: lo que hace falta recordar por si vuelve (ver `rejoin`). */
  async depart(accountId: string): Promise<void> {
    const parted = await this.ctx.db
      .select({ id: passes.targetId })
      .from(passes)
      .where(and(eq(passes.passerId, accountId), eq(passes.separated, true)));
    const blocked = await this.ctx.identity.blockedIds(accountId);
    await this.traces.leaveAccount(await this.ctx.identity.contactDigests(accountId), {
      removed: await this.isRemoved(accountId),
      separated: [...new Set([...parted.map(({ id }) => id), ...blocked])],
    });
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
  async setRemoved(accountId: string, removed: boolean, db: CitasDb = this.ctx.db) {
    if (removed)
      await db
        .insert(removals)
        .values({ accountId, removedAt: this.ctx.clock.now() })
        .onConflictDoNothing();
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
      visible.set(id, { account, row: this.open(row) });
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
   * mirar también las preferencias guardadas de cada uno.
   */
  async page(where: SQL | undefined, limit: number, offset: number): Promise<ProfileRow[]> {
    const rows = await this.select()
      .leftJoin(preferences, eq(preferences.accountId, profiles.accountId))
      .where(and(isNull(removals.accountId), where))
      .orderBy(desc(profiles.updatedAt), profiles.accountId)
      .limit(limit)
      .offset(offset);
    return rows.map((row) => this.open(row));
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

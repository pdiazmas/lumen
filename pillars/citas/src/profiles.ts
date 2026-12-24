import {
  ageOn,
  DATING_AGE_MIN,
  DATING_ANSWERS_MAX,
  DATING_CONSENT_VERSION,
  DATING_PHOTOS_MAX,
  LumenError,
  type DatingAnswer,
  type DatingProfile,
  type DatingProfileInput,
  type DatingStatus,
  type DatingVisibility,
  type LocationUpdate,
  type PublicProfile,
} from '@lumen/contracts';
import { and, desc, eq, getTableColumns, inArray, isNull, type SQL } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { coarse, distanceKm, fits, widen, withoutIntentions } from './compatibility';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { HiddenService } from './hidden';
import { toDatingMedia, type CitasMediaService } from './media';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import { involving, relationBetween } from './relations';
import {
  passes,
  likes,
  preferences,
  profiles,
  removals,
  type SensitiveProfile,
  type StoredAnswer,
} from './schema';
import { sealJson, unsealJson } from './sealing';

type StoredProfile = typeof profiles.$inferSelect;
type SelectedProfile = StoredProfile & { removedAt: Date | null };
/** Perfil con el género y la intención ya descifrados, y si lo ha retirado moderación. */
export type ProfileRow = Omit<SelectedProfile, 'sensitive'> & SensitiveProfile;
/** Un perfil con la cuenta de su dueño: lo que hace falta para enseñarlo. */
export interface VisibleProfile {
  account: PublicProfile;
  row: ProfileRow;
}

const purpose = (accountId: string) => `citas.profile:${accountId}`;

const OLDEST = 120;

/** Fotos y notas de voz que usa un perfil. */
const mediaInUse = (row: Pick<ProfileRow, 'photoIds' | 'answers'>) => [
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
    private readonly evidence: EvidenceService,
  ) {}

  async status(accountId: string): Promise<DatingStatus> {
    const [account, row] = await Promise.all([this.account(accountId), this.row(accountId)]);
    const profile = account && row ? await this.present(account, row, true) : null;
    return {
      verified: account?.verified ?? false,
      profile,
      preferences: await this.preferences.get(accountId, profile?.age ?? null),
      visibility: { paused: row?.paused ?? false, incognito: row?.incognito ?? false },
      ...(await this.plans.current(accountId).then(({ plan, fromPlus }) => ({
        plan,
        planFromPlus: fromPlus,
      }))),
    };
  }

  /** Pausar el perfil o pasar a incógnito (CIT-28). */
  setVisibility(accountId: string, visibility: DatingVisibility): Promise<void> {
    return this.update(accountId, visibility);
  }

  /**
   * Crea o cambia el perfil propio. Sin identidad verificada no se puede (CIT-03), y para crearlo
   * hace falta el consentimiento explícito para los datos sensibles (RGPD art. 9.2.a).
   */
  async save(accountId: string, input: DatingProfileInput): Promise<DatingProfile> {
    const account = await this.account(accountId);
    if (!account?.verified) throw new LumenError('FORBIDDEN');
    const age = ageOn(input.birthDate, this.ctx.clock.now());
    if (age < DATING_AGE_MIN || age > OLDEST) throw new LumenError('VALIDATION_FAILED');
    await this.assertActive(accountId);
    const answers = await this.checkMedia(accountId, input);
    const now = this.ctx.clock.now();
    const { photoIds, birthDate, gender, intention, job, city, opener } = input;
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
      if (!stored) {
        if (!input.sensitiveConsent) throw new LumenError('VALIDATION_FAILED');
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
      const [changed] = await tx
        .update(profiles)
        .set(values)
        .where(eq(profiles.accountId, accountId))
        .returning();
      return { row: this.open(changed!), before: current };
    });
    if (before) {
      const keep = new Set([...mediaInUse(row), ...(await this.evidence.held(accountId))]);
      await this.media.removeOwned(
        accountId,
        mediaInUse(before).filter((id) => !keep.has(id)),
      );
    }
    return this.present(account, row, true);
  }

  /** Perfil de otra persona: solo desde un perfil de Citas propio y sin bloqueos. */
  async view(viewerId: string, accountId: string): Promise<DatingProfile> {
    if (viewerId === accountId) {
      const own = (await this.status(viewerId)).profile;
      if (!own) throw new LumenError('NOT_FOUND');
      return own;
    }
    const visible = await this.reachable(viewerId, accountId);
    if (!visible) throw new LumenError('NOT_FOUND');
    return this.present(visible.account, visible.row, false);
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

  /** Las dos encajan: `viewer` con lo que pide la otra y la otra con lo que pide `viewer`. */
  private async compatible(viewer: ProfileRow, other: ProfileRow): Promise<boolean> {
    const today = this.ctx.clock.now();
    const ages = new Map([viewer, other].map((p) => [p.accountId, ageOn(p.birthDate, today)]));
    const wanted = await this.preferences.many(ages);
    const mine = withoutIntentions(wanted.get(viewer.accountId)!);
    const theirs = withoutIntentions(wanted.get(other.accountId)!);
    const km = distanceKm(viewer, other);
    return (
      fits(mine.expandRange ? widen(mine) : mine, other, today, km) &&
      fits(theirs, viewer, today, km)
    );
  }

  /** Quién puede ver las fotos y notas de voz de `ownerId`: quien puede ver su perfil. */
  canSeeMediaOf(viewerId: string) {
    return async (ownerId: string) =>
      ownerId === viewerId || (await this.reachable(viewerId, ownerId)) !== null;
  }

  /** Guarda solo la casilla de la cuadrícula en la que cae la ubicación: nunca se devuelve. */
  async locate(accountId: string, location: LocationUpdate): Promise<void> {
    await this.update(accountId, coarse(location));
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
    const [removed] = await this.ctx.db
      .select()
      .from(removals)
      .where(eq(removals.accountId, accountId));
    if (removed) throw new LumenError('FORBIDDEN');
  }

  /** Lo que no se borra de una cuenta: lo que enseña su perfil y lo que está en una denuncia. */
  async inUse(accountId: string): Promise<string[]> {
    const row = await this.row(accountId);
    return [...(row ? mediaInUse(row) : []), ...(await this.evidence.held(accountId))];
  }

  /**
   * Borrar el perfil propio, con sus likes y descartes: quien vuelve empieza de cero, sin matches de
   * antes. Se quedan las separaciones (match deshecho o denuncia), a quién se oculta y el plan. Uno
   * retirado por moderación no se borra a mano; sí con la baja de la cuenta (`purge`).
   */
  async remove(accountId: string): Promise<void> {
    await this.assertActive(accountId);
    await this.ctx.db.transaction(async (tx) => {
      await tx.delete(profiles).where(eq(profiles.accountId, accountId));
      await tx.delete(likes).where(involving(accountId));
      await tx
        .delete(passes)
        .where(and(eq(passes.passerId, accountId), eq(passes.separated, false)));
    });
    await this.preferences.purge(accountId);
    await this.media.removeUnused(accountId, await this.evidence.held(accountId));
  }

  /** Borra el perfil de Citas con sus fotos, notas de voz y preferencias, al borrar la cuenta. */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(profiles).where(eq(profiles.accountId, accountId));
    await this.ctx.db.delete(removals).where(eq(removals.accountId, accountId));
    await this.preferences.purge(accountId);
    await this.media.removeUnused(accountId, []);
  }

  /** Retira el perfil de una cuenta por decisión de moderación, o lo devuelve (TRV-07). */
  async setRemoved(accountId: string, removed: boolean): Promise<void> {
    if (removed)
      await this.ctx.db
        .insert(removals)
        .values({ accountId, removedAt: this.ctx.clock.now() })
        .onConflictDoNothing();
    else await this.ctx.db.delete(removals).where(eq(removals.accountId, accountId));
  }

  /** Comprueba que las fotos y audios son propios y del tipo de cada sitio. */
  private async checkMedia(accountId: string, input: DatingProfileInput): Promise<StoredAnswer[]> {
    const answers: StoredAnswer[] = input.answers.map((a) =>
      a.kind === 'texto'
        ? { prompt: a.prompt, kind: a.kind, text: a.text, mediaId: null }
        : { prompt: a.prompt, kind: a.kind, text: null, mediaId: a.mediaId },
    );
    const ofKind = (kind: 'foto' | 'voz') =>
      answers.flatMap((a) => (a.kind === kind && a.mediaId ? [a.mediaId] : []));
    const ids = mediaInUse({ photoIds: input.photoIds, answers });
    if (new Set(ids).size !== ids.length) throw new LumenError('VALIDATION_FAILED');
    await this.media.owned(accountId, [...input.photoIds, ...ofKind('foto')], 'foto');
    await this.media.owned(accountId, ofKind('voz'), 'voz');
    return answers;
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

  /** Presenta varios perfiles ajenos con una sola consulta de fotos y notas de voz. */
  async presentMany(items: VisibleProfile[]) {
    const media = await this.media.byIds(items.flatMap(({ row }) => mediaInUse(row)));
    const shown = new Map<string, DatingProfile>();
    for (const { account, row } of items)
      shown.set(account.accountId, this.shape(account, row, false, media));
    return shown;
  }

  async account(accountId: string): Promise<PublicProfile | null> {
    const [account] = await this.ctx.identity.profiles([accountId]);
    return account ?? null;
  }

  async row(accountId: string): Promise<ProfileRow | null> {
    const [row] = await this.select().where(eq(profiles.accountId, accountId));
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
  private select() {
    return this.ctx.db
      .select({ ...getTableColumns(profiles), removedAt: removals.removedAt })
      .from(profiles)
      .leftJoin(removals, eq(removals.accountId, profiles.accountId))
      .$dynamic();
  }

  /** Descifra el género y la intención, ligados a la cuenta (SEC-15). */
  open({
    sensitive,
    removedAt = null,
    ...row
  }: StoredProfile & Partial<SelectedProfile>): ProfileRow {
    return {
      ...row,
      removedAt,
      ...unsealJson<SensitiveProfile>(this.ctx.keys.field, purpose(row.accountId), sensitive),
    };
  }

  async present(account: PublicProfile, row: ProfileRow, own: boolean): Promise<DatingProfile> {
    return this.shape(account, row, own, await this.media.byIds(mediaInUse(row)));
  }

  private shape(
    account: PublicProfile,
    row: ProfileRow,
    own: boolean,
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
    return {
      ...account,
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

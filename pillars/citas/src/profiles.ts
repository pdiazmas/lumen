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
  type ModeSource,
  type PublicProfile,
} from '@lumen/contracts';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { HiddenService } from './hidden';
import { toDatingMedia, type CitasMediaService } from './media';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import { likes, passes, profiles, type SensitiveProfile, type StoredAnswer } from './schema';
import { sealJson, unsealJson } from './sealing';

type StoredProfile = typeof profiles.$inferSelect;
/** Perfil con el género y la intención ya descifrados. */
export type ProfileRow = Omit<StoredProfile, 'sensitive'> & SensitiveProfile;

const purpose = (accountId: string) => `citas.profile:${accountId}`;

const OLDEST = 120;

/** Fotos y notas de voz que usa un perfil. */
const mediaInUse = (row: Pick<ProfileRow, 'photoIds' | 'answers'>) => [
  ...row.photoIds,
  ...row.answers.flatMap((a) => (a.mediaId ? [a.mediaId] : [])),
];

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
      if (location) await this.update(accountId, { lat: null, lon: null });
    },
  };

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
    const answers = await this.checkMedia(accountId, input);
    const now = this.ctx.clock.now();
    const { photoIds, birthDate, gender, intention, job, city, opener } = input;
    const sensitive: SensitiveProfile = { gender, intention };
    const values = {
      birthDate,
      sensitive: sealJson(this.ctx.keys.field, purpose(accountId), sensitive),
      job,
      city,
      photoIds,
      answers,
      opener,
      updatedAt: now,
    };
    const current = await this.row(accountId);
    if (current?.removedAt) throw new LumenError('FORBIDDEN');
    const exists = current !== null;
    if (!exists && !input.sensitiveConsent) throw new LumenError('VALIDATION_FAILED');
    const [row] = await this.ctx.db
      .insert(profiles)
      .values({
        accountId,
        ...values,
        consentedAt: now,
        consentVersion: DATING_CONSENT_VERSION,
        createdAt: now,
      })
      .onConflictDoUpdate({ target: profiles.accountId, set: values })
      .returning();
    await this.media.removeUnused(accountId);
    return this.present(account, this.open(row!), true);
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
   * Perfil que se puede abrir por su enlace: el mismo que saldría en Descubrir. Quien se oculta de
   * alguien no se cruza con esa persona; en pausa solo siguen viéndolo quienes ya tienen un «me
   * gusta» de por medio, y en incógnito solo aquellos a quienes ha dado «me gusta» (CIT-28, CIT-36).
   */
  private async reachable(viewerId: string, accountId: string) {
    const visible = await this.visibleTo(viewerId, accountId);
    if (!visible) return null;
    if (await this.hidden.isApart(viewerId, accountId)) return null;
    // Tras deshacer un match o denunciar quedan descartes en los dos sentidos: ya no se abren.
    if (await this.partedWays(viewerId, accountId)) return null;
    const { paused, incognito } = visible.row;
    if (!paused && !incognito) return visible;
    const given = await this.ctx.db
      .select({ likerId: likes.likerId })
      .from(likes)
      .where(
        or(
          and(eq(likes.likerId, accountId), eq(likes.targetId, viewerId)),
          and(eq(likes.likerId, viewerId), eq(likes.targetId, accountId)),
        ),
      );
    const likedByOwner = given.some((like) => like.likerId === accountId);
    if (incognito && !likedByOwner) return null;
    return given.length ? visible : null;
  }

  /** Las dos personas se han descartado entre sí: es la marca que deja `LikeService.separate`. */
  private async partedWays(a: string, b: string): Promise<boolean> {
    const rows = await this.ctx.db
      .select({ passerId: passes.passerId })
      .from(passes)
      .where(
        or(
          and(eq(passes.passerId, a), eq(passes.targetId, b)),
          and(eq(passes.passerId, b), eq(passes.targetId, a)),
        ),
      );
    return rows.length === 2;
  }

  /** Quién puede ver las fotos y notas de voz de `ownerId`: quien puede ver su perfil. */
  canSeeMediaOf(viewerId: string) {
    return async (ownerId: string) =>
      ownerId === viewerId || (await this.reachable(viewerId, ownerId)) !== null;
  }

  /** Guarda la ubicación redondeada a dos decimales (unos 1 km): nunca se devuelve. */
  async locate(accountId: string, { lat, lon }: LocationUpdate): Promise<void> {
    const round = (n: number) => Math.round(n * 100) / 100;
    await this.update(accountId, { lat: round(lat), lon: round(lon) });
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
    if ((await this.row(accountId))?.removedAt) throw new LumenError('FORBIDDEN');
  }

  /**
   * Borrar el perfil propio. Uno retirado por moderación no se borra a mano: volvería a crearse
   * limpio y se perderían las fotos del caso. Sí se borra con la baja de la cuenta (`purge`).
   */
  async remove(accountId: string): Promise<void> {
    if ((await this.row(accountId))?.removedAt) throw new LumenError('FORBIDDEN');
    await this.purge(accountId);
  }

  /** Borra el perfil de Citas con sus fotos, notas de voz y preferencias. */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(profiles).where(eq(profiles.accountId, accountId));
    await this.media.removeUnused(accountId);
    await this.preferences.purge(accountId);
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
    const [viewer, account, viewerRow, row] = await Promise.all([
      this.account(viewerId),
      this.account(accountId),
      this.row(viewerId),
      this.row(accountId),
    ]);
    // Un perfil retirado por moderación ni se ve ni mira a nadie (SEG-63).
    if (!viewer?.verified || !viewerRow || viewerRow.removedAt) return null;
    if (!account?.verified || !row || row.removedAt) return null;
    if (await this.ctx.identity.isBlockedBetween(viewerId, accountId)) return null;
    return { account, row };
  }

  /**
   * Lo mismo que `visibleTo` para muchas personas a la vez, con las mismas reglas y tres consultas
   * en total en lugar de varias por persona (listas de matches y de likes).
   */
  async visibleMany(viewerId: string, accountIds: string[]) {
    const visible = new Map<string, { account: PublicProfile; row: ProfileRow }>();
    if (!accountIds.length) return visible;
    const [accounts, rows, blocked] = await Promise.all([
      this.ctx.identity.profiles([viewerId, ...accountIds]),
      this.ctx.db
        .select()
        .from(profiles)
        .where(inArray(profiles.accountId, [viewerId, ...accountIds])),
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
  async presentMany(items: { account: PublicProfile; row: ProfileRow }[]) {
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
    const [row] = await this.ctx.db
      .select()
      .from(profiles)
      .where(eq(profiles.accountId, accountId));
    return row ? this.open(row) : null;
  }

  /** Descifra el género y la intención, ligados a la cuenta (SEC-15). */
  open({ sensitive, ...row }: StoredProfile): ProfileRow {
    return {
      ...row,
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

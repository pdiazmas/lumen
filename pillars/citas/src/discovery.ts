import {
  ageOn,
  LumenError,
  type DatingPreferences,
  type Discover,
  type DiscoverCard,
} from '@lumen/contracts';
import { and, desc, eq, isNull, ne, notInArray } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { HiddenService } from './hidden';
import { answeredBy, type LikeService } from './likes';
import type { MatchService } from './matches';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import type { ProfileRow, ProfileService } from './profiles';
import { profiles } from './schema';

const PAGE = 20;
/** Perfiles que se miran en cada tanda y cuántas tandas como mucho por petición. */
const CANDIDATES = 300;
const BATCHES_MAX = 10;
const EARTH_KM = 6371;
/** Si se acaban los perfiles y se permite, el rango se abre unos años y el doble de distancia. */
const EXPAND_YEARS = 3;
const EXPAND_DISTANCE = 2;

type Range = Pick<
  DatingPreferences,
  'interestedIn' | 'ageMin' | 'ageMax' | 'maxDistanceKm' | 'intentions'
>;

/**
 * La distancia se enseña por tramos («a menos de 5 km»), nunca exacta: con la cifra en kilómetros
 * y unas cuantas consultas desde sitios distintos se podía situar a una persona (SEG-64).
 */
const DISTANCE_BANDS_KM = [2, 5, 10, 25, 50, 100, 250, 500];
export const distanceBand = (km: number): number | null =>
  DISTANCE_BANDS_KM.find((limit) => km < limit) ?? null;

/** Distancia entre dos puntos en km (fórmula del semiverseno). */
function distanceKm(a: Pick<ProfileRow, 'lat' | 'lon'>, b: Pick<ProfileRow, 'lat' | 'lon'>) {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

const widen = (p: Range): Range => ({
  ...p,
  ageMin: p.ageMin - EXPAND_YEARS,
  ageMax: p.ageMax + EXPAND_YEARS,
  maxDistanceKm: p.maxDistanceKm * EXPAND_DISTANCE,
});

/** Una persona encaja con las preferencias de otra: género, edad, distancia e intención. */
const fits = (prefs: Range, row: ProfileRow, age: number, km: number | null) =>
  prefs.interestedIn.includes(row.gender) &&
  (!prefs.intentions.length || prefs.intentions.includes(row.intention)) &&
  age >= prefs.ageMin &&
  age <= prefs.ageMax &&
  (km === null || km <= prefs.maxDistanceKm);

/**
 * Descubrir (CIT-05): perfiles verificados que encajan con tus preferencias y tú con las suyas,
 * sin bloqueos, sin quien se oculta de ti o de quien te ocultas (CIT-36), sin pausados y sin gente a
 * la que ya diste like o pasaste. Quien está en incógnito solo sale si te ha dado like (CIT-28).
 * Primero quien te ha dado like (antes con Premium) y luego los perfiles cambiados más recientemente.
 */
export class DiscoveryService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly preferences: PreferencesService,
    private readonly likes: LikeService,
    private readonly matches: MatchService,
    private readonly plans: PlanService,
    private readonly hidden: HiddenService,
  ) {}

  async discover(viewerId: string): Promise<Discover> {
    const [me, account] = await Promise.all([
      this.profiles.row(viewerId),
      this.profiles.account(viewerId),
    ]);
    if (!me) throw new LumenError('NOT_FOUND');
    const superlikesLeft = await this.likes.superlikesLeft(viewerId);
    // En pausa o retirado por moderación no se reparten tarjetas (SEG-63).
    if (!account?.verified || me.paused || me.removedAt) return { cards: [], superlikesLeft };
    const today = this.ctx.clock.now();
    const myAge = ageOn(me.birthDate, today);
    const [stored, perks, admirers] = await Promise.all([
      this.preferences.get(viewerId, myAge),
      this.plans.perks(viewerId),
      this.matches.admirers(viewerId),
    ]);
    const myPrefs = perks.filters ? stored : { ...stored, intentions: [] };
    // Se mira por tandas, de los perfiles más recientes a los más antiguos, hasta llenar una
    // página: con una sola tanda, quien no encajaba con los últimos no veía a nadie (EST-89).
    const strict: ProfileRow[] = [];
    const wide: ProfileRow[] = [];
    for (let batch = 0; batch < BATCHES_MAX && strict.length < PAGE; batch++) {
      const found = await this.candidates(viewerId, batch * CANDIDATES);
      const rows = found.filter((row) => !row.incognito || admirers.has(row.accountId));
      const ages = new Map(rows.map((r) => [r.accountId, ageOn(r.birthDate, today)]));
      const theirPrefs = await this.preferences.many(ages);
      const pick = (mine: Range) =>
        rows.filter((row) => {
          const km = distanceKm(me, row);
          const theirs = { ...theirPrefs.get(row.accountId)!, intentions: [] };
          return fits(mine, row, ages.get(row.accountId)!, km) && fits(theirs, me, myAge, km);
        });
      strict.push(...pick(myPrefs));
      if (myPrefs.expandRange && wide.length < PAGE) wide.push(...pick(widen(myPrefs)));
      if (found.length < CANDIDATES) break;
    }
    const chosen = strict.length ? strict : wide;
    const priority = await this.plans.prioritized([...admirers]);
    const rank = (id: string) => (admirers.has(id) ? 1 : 0) + (priority.has(id) ? 1 : 0);
    chosen.sort((a, b) => rank(b.accountId) - rank(a.accountId));
    return { cards: await this.cards(me, chosen.slice(0, PAGE)), superlikesLeft };
  }

  /** Perfiles con los que aún no has hecho nada, sin bloqueos, del más reciente al más antiguo. */
  private async candidates(viewerId: string, offset: number): Promise<ProfileRow[]> {
    const db = this.ctx.db;
    const { liked, passed } = answeredBy(db, viewerId);
    const apart = [
      ...(await this.ctx.identity.blockedIds(viewerId)),
      ...(await this.hidden.apart(viewerId)),
    ];
    const rows = await db
      .select()
      .from(profiles)
      .where(
        and(
          ne(profiles.accountId, viewerId),
          notInArray(profiles.accountId, liked),
          notInArray(profiles.accountId, passed),
          eq(profiles.paused, false),
          isNull(profiles.removedAt),
          apart.length ? notInArray(profiles.accountId, apart) : undefined,
        ),
      )
      .orderBy(desc(profiles.updatedAt), profiles.accountId)
      .limit(CANDIDATES)
      .offset(offset);
    return rows.map((row) => this.profiles.open(row));
  }

  /** Solo cuentas activas y verificadas (CIT-03). */
  private async cards(me: ProfileRow, rows: ProfileRow[]): Promise<DiscoverCard[]> {
    if (!rows.length) return [];
    const accounts = await this.ctx.identity.profiles(rows.map((r) => r.accountId));
    const byId = new Map(accounts.filter((a) => a.verified).map((a) => [a.accountId, a]));
    const visible = rows.flatMap((row) => {
      const account = byId.get(row.accountId);
      return account ? [{ account, row }] : [];
    });
    const shown = await this.profiles.presentMany(visible);
    const cards = visible.map(({ account, row }): DiscoverCard => {
      const km = distanceKm(me, row);
      return {
        profile: shown.get(account.accountId)!,
        distanceKm: km === null ? null : distanceBand(km),
      };
    });
    return cards;
  }
}

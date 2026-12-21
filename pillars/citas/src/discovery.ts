import {
  ageOn,
  LumenError,
  type DatingPreferences,
  type Discover,
  type DiscoverCard,
  type Gender,
} from '@lumen/contracts';
import { and, desc, ne, notInArray } from 'drizzle-orm';
import type { CitasContext } from './context';
import { answeredBy, type LikeService } from './likes';
import type { MatchService } from './matches';
import type { PreferencesService } from './preferences';
import type { ProfileRow, ProfileService } from './profiles';
import { profiles } from './schema';

const PAGE = 20;
const CANDIDATES = 300;
const EARTH_KM = 6371;
/** Si se acaban los perfiles y se permite, el rango se abre unos años y el doble de distancia. */
const EXPAND_YEARS = 3;
const EXPAND_DISTANCE = 2;

type Range = Pick<DatingPreferences, 'interestedIn' | 'ageMin' | 'ageMax' | 'maxDistanceKm'>;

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
  interestedIn: p.interestedIn,
  ageMin: p.ageMin - EXPAND_YEARS,
  ageMax: p.ageMax + EXPAND_YEARS,
  maxDistanceKm: p.maxDistanceKm * EXPAND_DISTANCE,
});

/** Una persona encaja con las preferencias de otra: género, edad y distancia. */
const fits = (prefs: Range, gender: Gender, age: number, km: number | null) =>
  prefs.interestedIn.includes(gender) &&
  age >= prefs.ageMin &&
  age <= prefs.ageMax &&
  (km === null || km <= prefs.maxDistanceKm);

/**
 * Descubrir (CIT-05): perfiles verificados que encajan con tus preferencias y tú con las suyas,
 * sin bloqueos ni gente a la que ya diste like o pasaste. Primero quien te ha dado like y luego los
 * perfiles cambiados más recientemente.
 */
export class DiscoveryService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly preferences: PreferencesService,
    private readonly likes: LikeService,
    private readonly matches: MatchService,
  ) {}

  async discover(viewerId: string): Promise<Discover> {
    const [me, account] = await Promise.all([
      this.profiles.row(viewerId),
      this.profiles.account(viewerId),
    ]);
    if (!me) throw new LumenError('NOT_FOUND');
    const superlikesLeft = await this.likes.superlikesLeft(viewerId);
    if (!account?.verified) return { cards: [], superlikesLeft };
    const today = this.ctx.clock.now();
    const myAge = ageOn(me.birthDate, today);
    const myPrefs = await this.preferences.get(viewerId, myAge);
    const rows = await this.candidates(viewerId);
    const ages = new Map(rows.map((r) => [r.accountId, ageOn(r.birthDate, today)]));
    const theirPrefs = await this.preferences.many(ages);
    const pick = (expand: boolean) =>
      rows.filter((row) => {
        const km = distanceKm(me, row);
        const theirs = theirPrefs.get(row.accountId)!;
        return (
          fits(expand ? widen(myPrefs) : myPrefs, row.gender, ages.get(row.accountId)!, km) &&
          fits(theirs, me.gender, myAge, km)
        );
      });
    let chosen = pick(false);
    if (!chosen.length && myPrefs.expandRange) chosen = pick(true);
    const admirers = await this.matches.admirers(viewerId);
    chosen.sort((a, b) => Number(admirers.has(b.accountId)) - Number(admirers.has(a.accountId)));
    return { cards: await this.cards(me, chosen.slice(0, PAGE)), superlikesLeft };
  }

  /** Perfiles con los que aún no has hecho nada, sin bloqueos, del más reciente al más antiguo. */
  private async candidates(viewerId: string): Promise<ProfileRow[]> {
    const db = this.ctx.db;
    const { liked, passed } = answeredBy(db, viewerId);
    const blocked = await this.ctx.identity.blockedIds(viewerId);
    return db
      .select()
      .from(profiles)
      .where(
        and(
          ne(profiles.accountId, viewerId),
          notInArray(profiles.accountId, liked),
          notInArray(profiles.accountId, passed),
          blocked.length ? notInArray(profiles.accountId, blocked) : undefined,
        ),
      )
      .orderBy(desc(profiles.updatedAt))
      .limit(CANDIDATES);
  }

  /** Solo cuentas activas y verificadas (CIT-03). */
  private async cards(me: ProfileRow, rows: ProfileRow[]): Promise<DiscoverCard[]> {
    if (!rows.length) return [];
    const accounts = await this.ctx.identity.profiles(rows.map((r) => r.accountId));
    const byId = new Map(accounts.filter((a) => a.verified).map((a) => [a.accountId, a]));
    const cards: DiscoverCard[] = [];
    for (const row of rows) {
      const account = byId.get(row.accountId);
      if (!account) continue;
      const km = distanceKm(me, row);
      cards.push({
        profile: await this.profiles.present(account, row, false),
        distanceKm: km === null ? null : Math.max(1, Math.round(km)),
      });
    }
    return cards;
  }
}

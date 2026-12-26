import {
  ageOn,
  DATING_AGE_MAX,
  LumenError,
  type Discover,
  type DiscoverCard,
} from '@lumen/contracts';
import { and, between, eq, gte, isNull, lte, ne, notInArray, or, type SQL } from 'drizzle-orm';
import {
  boxAround,
  distanceBand,
  distanceKm,
  fits,
  widen,
  withoutIntentions,
  type Range,
} from './compatibility';
import type { CitasContext } from './context';
import type { HiddenService } from './hidden';
import type { LikeService } from './likes';
import type { Admirer, MatchService } from './matches';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import type { ProfileRow, ProfileService, VisibleProfile } from './profiles';
import { answeredBy } from './relations';
import { preferences, profiles } from './schema';

const PAGE = 20;
/** Perfiles que se miran en cada tanda y cuántas tandas como mucho por petición. */
const CANDIDATES = 300;
const BATCHES_MAX = 10;

/** Fecha (AAAA-MM-DD) de hace unos años, con días de margen: el filtro exacto se hace al leer. */
function yearsBefore(today: Date, years: number, marginDays: number): string {
  const date = new Date(today);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + marginDays);
  return date.toISOString().slice(0, 10);
}

/**
 * Descubrir (CIT-05): perfiles verificados que encajan con tus preferencias y tú con las suyas,
 * sin bloqueos, sin quien se oculta de ti o de quien te ocultas (CIT-36), sin pausados y sin gente a
 * la que ya diste like o pasaste. Quien está en incógnito solo sale si te ha dado like (CIT-28).
 * Primero quien te ha dado like y encaja con lo que buscas (antes los destacados y luego Premium), y
 * después los perfiles cambiados más recientemente.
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
    const [me, account, superlikesLeft] = await Promise.all([
      this.profiles.row(viewerId),
      this.profiles.account(viewerId),
      this.likes.superlikesLeft(viewerId),
    ]);
    if (!me) throw new LumenError('NOT_FOUND');
    // En pausa o retirado por moderación no se reparten tarjetas (SEG-63).
    if (!account?.verified || me.paused || me.removedAt) return { cards: [], superlikesLeft };
    const today = this.ctx.clock.now();
    const [stored, perks, admirers] = await Promise.all([
      this.preferences.get(viewerId, ageOn(me.birthDate, today)),
      this.plans.perks(viewerId),
      this.matches.admirers(viewerId),
    ]);
    const mine = perks.filters ? stored : withoutIntentions(stored);
    const widest = mine.expandRange ? widen(mine) : mine;

    // Quien encaja, y quien solo encaja con el rango abierto: estos salen si no queda nadie más.
    const strict: VisibleProfile[] = [];
    const wide: VisibleProfile[] = [];
    const sort = (people: VisibleProfile[]) => {
      for (const person of people) {
        const km = distanceKm(me, person.row);
        if (fits(mine, person.row, today, km)) strict.push(person);
        else if (fits(widest, person.row, today, km)) wide.push(person);
      }
    };
    sort(await this.ranked(admirers));

    // Se mira por tandas, de los perfiles más recientes a los más antiguos, hasta llenar una
    // página: con una sola tanda, quien no encajaba con los últimos no veía a nadie (EST-89).
    const where = await this.strangers(me, widest, admirers, today);
    for (let batch = 0; batch < BATCHES_MAX && strict.length < PAGE; batch++) {
      const rows = await this.profiles.page(where, CANDIDATES, batch * CANDIDATES);
      sort(await this.interested(me, rows, widest, today));
      if (rows.length < CANDIDATES) break;
    }
    const chosen = (strict.length ? strict : wide).slice(0, PAGE);
    const standouts = new Set(
      admirers.filter(({ like }) => like.superlike).map(({ like }) => like.likerId),
    );
    return { cards: await this.cards(me, chosen, standouts), superlikesLeft };
  }

  /** Quien te ha dado like: antes los destacados, luego quien tiene prioridad por su plan. */
  private async ranked(admirers: Admirer[]): Promise<VisibleProfile[]> {
    const priority = await this.plans.prioritized(admirers.map(({ like }) => like.likerId));
    const rank = ({ like }: Admirer) =>
      (like.superlike ? 2 : 0) + (priority.has(like.likerId) ? 1 : 0);
    return [...admirers].sort((a, b) => rank(b) - rank(a)).map(({ visible }) => visible);
  }

  /**
   * Perfiles con los que aún no hay nada y que podrían encajar. La base descarta por edad, por la
   * edad que pide la otra persona y por zona; el género y la intención están cifrados y se miran al
   * leer (SEC-15).
   */
  private async strangers(
    me: ProfileRow,
    widest: Range,
    admirers: Admirer[],
    today: Date,
  ): Promise<SQL | undefined> {
    const { liked, passed } = answeredBy(this.ctx.db, me.accountId);
    const myAge = Math.min(ageOn(me.birthDate, today), DATING_AGE_MAX);
    const apart = [
      ...(await this.ctx.identity.blockedIds(me.accountId)),
      ...(await this.hidden.apart(me.accountId)),
      ...admirers.map(({ like }) => like.likerId),
    ];
    return and(
      ne(profiles.accountId, me.accountId),
      notInArray(profiles.accountId, liked),
      notInArray(profiles.accountId, passed),
      eq(profiles.paused, false),
      eq(profiles.incognito, false),
      apart.length ? notInArray(profiles.accountId, apart) : undefined,
      lte(profiles.birthDate, yearsBefore(today, widest.ageMin, 1)),
      widest.ageMax < DATING_AGE_MAX
        ? gte(profiles.birthDate, yearsBefore(today, widest.ageMax + 1, -1))
        : undefined,
      or(
        isNull(preferences.accountId),
        and(lte(preferences.ageMin, myAge), gte(preferences.ageMax, myAge)),
      ),
      this.nearby(me, widest.maxDistanceKm),
    );
  }

  /** Dentro del rectángulo que contiene la distancia máxima; sin ubicación, no se descarta a nadie. */
  private nearby({ lat, lon }: ProfileRow, km: number): SQL | undefined {
    if (lat === null || lon === null) return undefined;
    const box = boxAround({ lat, lon }, km);
    return or(
      isNull(profiles.lat),
      and(
        between(profiles.lat, box.latMin, box.latMax),
        box.lon ? between(profiles.lon, box.lon.min, box.lon.max) : undefined,
      ),
    );
  }

  /** De una tanda, las cuentas activas y verificadas (CIT-03) a las que también les encajo. */
  private async interested(
    me: ProfileRow,
    rows: ProfileRow[],
    widest: Range,
    today: Date,
  ): Promise<VisibleProfile[]> {
    const possible = rows.filter((row) => fits(widest, row, today, distanceKm(me, row)));
    const wanted = await this.preferences.many(
      new Map(possible.map((row) => [row.accountId, ageOn(row.birthDate, today)])),
    );
    const mutual = possible.filter((row) =>
      fits(withoutIntentions(wanted.get(row.accountId)!), me, today, distanceKm(me, row)),
    );
    if (!mutual.length) return [];
    const accounts = await this.ctx.identity.profiles(mutual.map((row) => row.accountId));
    const verified = new Map(accounts.filter((a) => a.verified).map((a) => [a.accountId, a]));
    return mutual.flatMap((row) => {
      const account = verified.get(row.accountId);
      return account ? [{ account, row }] : [];
    });
  }

  private async cards(
    me: ProfileRow,
    people: VisibleProfile[],
    standouts: ReadonlySet<string>,
  ): Promise<DiscoverCard[]> {
    const shown = await this.profiles.presentMany(people, 'desconocido');
    return people.map(({ account, row }): DiscoverCard => {
      const km = distanceKm(me, row);
      return {
        profile: shown.get(account.accountId)!,
        distanceKm: km === null ? null : distanceBand(km),
        superlike: standouts.has(account.accountId),
      };
    });
  }
}

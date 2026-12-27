import {
  ageOn,
  DATING_AGE_MAX,
  LumenError,
  type Discover,
  type DiscoverCard,
} from '@lumen/contracts';
import { and, between, eq, gte, isNull, lte, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import {
  boxAround,
  distanceBand,
  distanceKm,
  fits,
  isOnlyFriends,
  isoDay,
  shownPlace,
  EXPAND_YEARS,
  widest,
  withoutIntentions,
  type Range,
} from './compatibility';
import type { CitasContext } from './context';
import type { HiddenService } from './hidden';
import type { LikeService } from './likes';
import type { Admirer, MatchService } from './matches';
import type { PlanService } from './plans';
import type { PreferencesService } from './preferences';
import type { PageEnd, ProfileRow, ProfileService, VisibleProfile } from './profiles';
import { answeredBy } from './relations';
import { preferences, profiles } from './schema';

const PAGE = 20;
/** Perfiles que se miran en cada tanda y cuántas tandas como mucho por petición. */
const CANDIDATES = 300;
const BATCHES_MAX = 10;
/** A quien no abre Citas en 30 días no se le enseña a gente nueva: no contestaría. */
const UNSEEN_MS = 30 * 24 * 3600_000;

/** Alguien que podría salir, y si solo encaja abriendo lo que pide. */
interface Candidate extends VisibleProfile {
  stretched?: boolean;
}

/** Fecha (AAAA-MM-DD) de hace unos años, con días de margen: el filtro exacto se hace al leer. */
function yearsBefore(today: Date, years: number, marginDays: number): string {
  const date = new Date(today);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + marginDays);
  return isoDay(date);
}

/** Antes quien busca lo mismo, luego quien aún no lo sabe y al final el resto (CIT-02). */
function sameIntention(me: ProfileRow, people: VisibleProfile[]): VisibleProfile[] {
  const rank = ({ row }: VisibleProfile) =>
    row.intention === me.intention ? 0 : row.intention === 'nolose' ? 1 : 2;
  return [...people].sort((a, b) => rank(a) - rank(b));
}

/**
 * Descubrir (CIT-05): perfiles verificados que encajan con tus preferencias y tú con las suyas,
 * sin bloqueos, sin quien se oculta de ti o de quien te ocultas (CIT-36), sin pausados y sin gente a
 * la que ya diste like o pasaste. Quien está en incógnito o lleva un
 * mes sin entrar solo sale si te ha dado like (CIT-28).
 * Primero quien te ha dado like y encaja con lo que buscas (antes los destacados y luego Premium), y
 * después los demás: antes quien busca lo mismo, y a igualdad los perfiles cambiados más recientemente.
 * Si no queda nadie, quien encaja al abrir el rango de las dos personas, si las dos lo permiten.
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
    await this.profiles.seen(viewerId);
    // En pausa o retirado por moderación no se reparten tarjetas (SEG-63).
    if (!account?.verified || me.paused || me.removedAt) return { cards: [], superlikesLeft };
    const today = this.ctx.clock.now();
    const [wanted, perks, admirers] = await Promise.all([
      this.preferences.many(new Map([[viewerId, ageOn(me.birthDate, today)]])),
      this.plans.perks(viewerId),
      this.matches.admirers(viewerId),
    ]);
    const stored = wanted.get(viewerId);
    // Con las suyas dañadas no se le enseña a quien quizá excluyó: antes tiene que guardarlas otra vez.
    if (!stored) return { cards: [], superlikesLeft };
    // Quien busca amistad puede ver solo a quien busca lo mismo sin pagar: si no, elegirlo no sirve.
    const mine = perks.filters || isOnlyFriends(me, stored) ? stored : withoutIntentions(stored);
    const reach = widest(mine);

    // Quien encaja, y quien solo encaja con el rango abierto: estos salen si no queda nadie más.
    const strict: VisibleProfile[] = [];
    const wide: VisibleProfile[] = [];
    const sort = (people: Candidate[], anywhere = false) => {
      for (const { stretched, ...person } of people) {
        // Quien ya te ha dado like no espera a que se acaben los demás: puede haber gastado un destacado.
        const km = anywhere ? null : distanceKm(me, shownPlace(person.row));
        if (!stretched && fits(anywhere ? reach : mine, person.row, today, km)) strict.push(person);
        else if (fits(reach, person.row, today, km)) wide.push(person);
      }
    };
    // Sale aunque esté lejos: puede haber viajado, o tú.
    sort(await this.ranked(admirers), true);
    const answered = strict.length;

    // Se mira por tandas, de los perfiles más recientes a los más antiguos, hasta llenar una
    // página: con una sola tanda, quien no encajaba con los últimos no veía a nadie (EST-89).
    const where = await this.strangers(me, reach, admirers, today);
    let last: PageEnd | undefined;
    for (let batch = 0; batch < BATCHES_MAX && strict.length < PAGE; batch++) {
      const page = await this.profiles.page(where, CANDIDATES, last);
      last = page.last;
      sort(await this.interested(me, page.rows, reach, today));
      if (!last) break;
    }
    const found = strict.length ? strict : wide;
    const chosen = [...found.slice(0, answered), ...sameIntention(me, found.slice(answered))].slice(
      0,
      PAGE,
    );
    const standouts = new Map(
      admirers.flatMap(({ like }) => (like.superlike ? [[like.likerId, like]] : [])),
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
    reach: Range,
    admirers: Admirer[],
    today: Date,
  ): Promise<SQL | undefined> {
    const { liked, passed } = answeredBy(this.ctx.db, me.accountId);
    const myAge = Math.min(ageOn(me.birthDate, today), DATING_AGE_MAX);
    const margin = sql`(case when ${preferences.expandRange} then ${EXPAND_YEARS}::int else 0 end)`;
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
      gte(profiles.seenOn, isoDay(new Date(today.getTime() - UNSEEN_MS))),
      apart.length ? notInArray(profiles.accountId, apart) : undefined,
      lte(profiles.birthDate, yearsBefore(today, reach.ageMin, 1)),
      reach.ageMax < DATING_AGE_MAX
        ? gte(profiles.birthDate, yearsBefore(today, reach.ageMax + 1, -1))
        : undefined,
      or(
        isNull(preferences.accountId),
        and(
          lte(sql`${preferences.ageMin} - ${margin}`, myAge),
          gte(sql`${preferences.ageMax} + ${margin}`, myAge),
        ),
      ),
      this.nearby(me, reach.maxDistanceKm),
    );
  }

  /** Dentro del rectángulo que contiene la distancia máxima; sin ubicación, no se descarta a nadie. */
  private nearby({ lat, lon }: ProfileRow, km: number): SQL | undefined {
    if (lat === null || lon === null) return undefined;
    const box = boxAround({ lat, lon }, km);
    return or(
      isNull(profiles.shownLat),
      and(
        between(profiles.shownLat, box.latMin, box.latMax),
        box.lon ? between(profiles.shownLon, box.lon.min, box.lon.max) : undefined,
      ),
    );
  }

  /** De una tanda, las cuentas activas y verificadas (CIT-03) a las que también les encajo. */
  private async interested(
    me: ProfileRow,
    rows: ProfileRow[],
    reach: Range,
    today: Date,
  ): Promise<Candidate[]> {
    const possible = rows.filter((row) => fits(reach, row, today, distanceKm(me, shownPlace(row))));
    const wanted = await this.preferences.many(
      new Map(possible.map((row) => [row.accountId, ageOn(row.birthDate, today)])),
    );
    const mutual = possible.flatMap((row) => {
      const stored = wanted.get(row.accountId);
      if (!stored) return [];
      const theirs = withoutIntentions(stored);
      const km = distanceKm(me, shownPlace(row));
      if (fits(theirs, me, today, km)) return [{ row, stretched: false }];
      return fits(widest(theirs), me, today, km) ? [{ row, stretched: true }] : [];
    });
    if (!mutual.length) return [];
    const accounts = await this.ctx.identity.profiles(mutual.map(({ row }) => row.accountId));
    const verified = new Map(accounts.filter((a) => a.verified).map((a) => [a.accountId, a]));
    return mutual.flatMap(({ row, stretched }) => {
      const account = verified.get(row.accountId);
      return account ? [{ account, row, stretched }] : [];
    });
  }

  private async cards(
    me: ProfileRow,
    people: VisibleProfile[],
    standouts: ReadonlyMap<string, Admirer['like']>,
  ): Promise<DiscoverCard[]> {
    const shown = await this.profiles.presentMany(people, 'desconocido');
    return people.map(({ account, row }): DiscoverCard => {
      const km = distanceKm(me, shownPlace(row));
      const band = km === null ? null : distanceBand(km);
      const standout = standouts.get(account.accountId);
      return {
        profile: shown.get(account.accountId)!,
        distanceKm: band,
        far: km !== null && band === null,
        superlike: !!standout,
        // Un destacado se lee antes de decidir; de un me gusta normal no se dice nada (CIT-09).
        liked: standout ? { item: standout.item, comment: standout.comment } : null,
      };
    });
  }
}

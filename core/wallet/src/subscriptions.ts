import type { Subscription, SubscriptionList } from '@lumen/contracts';
import { and, desc, eq, gte } from 'drizzle-orm';
import type { AccountService } from './accounts';
import { addDays, dayOf, idFrom, nextMonthDay } from './calendar';
import type { WalletContext } from './context';
import type { MerchantBlockService } from './merchant-blocks';
import { nameKey } from './names';
import { transfers } from './schema';

const DAY_MS = 24 * 3600_000;
/** Cuánto se mira atrás para encontrar cargos que se repiten. */
const LOOKBACK_DAYS = 120;
const CHARGES_MAX = 500;
const RHYTHMS = [
  { every: 'semanal', days: 7, slack: 1, perYear: 52 },
  { every: 'mensual', days: 30, slack: 4, perYear: 12 },
] as const;

export interface CardCharge {
  merchant: string;
  amountCents: number;
  at: Date;
}

/** Con más de estas rachas del mismo importe, es una compra de costumbre (el menú de cada día). */
const SAME_PRICE_MAX = 2;
/** Un precio que se multiplica o divide por más que esto no es el de la misma suscripción. */
const PRICE_CHANGE_MAX = 3;

type Rhythm = (typeof RHYTHMS)[number];
/** Los cargos de una suscripción, del más antiguo al más reciente. */
interface Series {
  rhythm: Rhythm;
  charges: CardCharge[];
}

const daysBetween = (a: CardCharge, b: CardCharge) =>
  Math.abs(a.at.getTime() - b.at.getTime()) / DAY_MS;

const rhythmOf = (a: CardCharge, b: CardCharge) =>
  RHYTHMS.find(({ days, slack }) => Math.abs(daysBetween(a, b) - days) <= slack);

function groupBy<T>(items: T[], keyOf: (item: T) => string | number): T[][] {
  const groups = new Map<string | number, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups.values()];
}

/** El día en que toca el siguiente cargo. */
function dueOn({ rhythm, charges }: Series): string {
  const day = dayOf(charges.at(-1)!.at);
  return rhythm.every === 'mensual'
    ? nextMonthDay(day, Number(day.slice(8)))
    : addDays(day, rhythm.days);
}

/**
 * Rachas de un mismo importe a un ritmo fijo. Cada cargo sigue la racha que lo esperaba o, si no la
 * hay, empieza una con un cargo suelto que esté a su ritmo: dos suscripciones del mismo precio son
 * dos rachas, y un cargo repetido a los pocos días se queda suelto.
 */
function seriesOf(charges: CardCharge[]): Series[] {
  const found: Series[] = [];
  const loose: CardCharge[] = [];
  for (const charge of charges) {
    const current = found.find((s) => rhythmOf(charge, s.charges.at(-1)!) === s.rhythm);
    const first = current ? -1 : loose.findIndex((other) => rhythmOf(charge, other));
    if (current) current.charges.push(charge);
    else if (first < 0) loose.push(charge);
    else {
      const [other] = loose.splice(first, 1) as [CardCharge];
      found.push({ rhythm: rhythmOf(charge, other)!, charges: [other, charge] });
    }
  }
  return found;
}

/**
 * Sigue las rachas con los cargos sueltos del mismo comercio que llegaron cuando tocaba: es la misma
 * suscripción con otro precio. Hasta que pasa la fecha no se da por hecho, porque aún puede llegar
 * el cargo de siempre. Cada cargo es de la racha con la fecha más cercana y, si empatan, del precio
 * más parecido.
 */
function follow(found: Series[], loose: Set<CardCharge>, today: string): void {
  for (;;) {
    const [best] = found
      .flatMap((series) => {
        const last = series.charges.at(-1)!;
        const due = dueOn(series);
        if (due >= today) return [];
        return [...loose].map((charge) => ({
          series,
          charge,
          away: Math.abs(Date.parse(due) - Date.parse(dayOf(charge.at))) / DAY_MS,
          change: Math.max(
            charge.amountCents / last.amountCents,
            last.amountCents / charge.amountCents,
          ),
        }));
      })
      .filter(
        ({ series, away, change }) => away <= series.rhythm.slack && change <= PRICE_CHANGE_MAX,
      )
      .sort((a, b) => a.away - b.away || a.change - b.change);
    if (!best) return;
    best.series.charges.push(best.charge);
    loose.delete(best.charge);
  }
}

/**
 * Suscripciones entre los cargos con tarjeta (BAN-08): el mismo comercio cobra el mismo importe al
 * menos dos veces y a un ritmo semanal o mensual, y el siguiente cargo aún no se ha pasado de fecha.
 * Los cargos llegan del más reciente al más antiguo.
 */
export function detectSubscriptions(
  charges: CardCharge[],
  now: Date,
): Omit<Subscription, 'blocked'>[] {
  const today = dayOf(now);
  return groupBy([...charges].reverse(), ({ merchant }) => nameKey(merchant)).flatMap((theirs) => {
    const byPrice = groupBy(theirs, ({ amountCents }) => amountCents).map(seriesOf);
    const regular = new Set(byPrice.flat().flatMap((series) => series.charges));
    const loose = new Set(theirs.filter((charge) => !regular.has(charge)));
    const found = byPrice.filter((same) => same.length <= SAME_PRICE_MAX).flat();
    follow(found, loose, today);
    return found.flatMap((series) => {
      const [before, last] = series.charges.slice(-2) as [CardCharge, CardCharge];
      const nextOn = dueOn(series);
      // El cargo que tocaba no llegó: la suscripción ya no está.
      if (addDays(nextOn, series.rhythm.slack) < today) return [];
      return [
        {
          merchant: last.merchant,
          amountCents: last.amountCents,
          ...(before.amountCents !== last.amountCents && { previousCents: before.amountCents }),
          every: series.rhythm.every,
          lastAt: last.at.toISOString(),
          nextOn,
          yearlyCents: last.amountCents * series.rhythm.perYear,
        },
      ];
    });
  });
}

/** Gestor de suscripciones (BAN-08): qué se repite, cuánto cuesta al año y si está bloqueado. */
export class SubscriptionService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly merchantBlocks: MerchantBlockService,
  ) {}

  async list(ownerId: string): Promise<SubscriptionList> {
    const account = await this.accounts.require(ownerId);
    const since = new Date(this.ctx.clock.now().getTime() - LOOKBACK_DAYS * DAY_MS);
    const [rows, blocked] = await Promise.all([
      this.ctx.db
        .select({
          merchant: transfers.concept,
          amountCents: transfers.amountCents,
          at: transfers.createdAt,
        })
        .from(transfers)
        .where(
          and(
            eq(transfers.debitAccountId, account.id),
            eq(transfers.kind, 'tarjeta'),
            gte(transfers.id, idFrom(since)),
          ),
        )
        .orderBy(desc(transfers.id))
        .limit(CHARGES_MAX),
      this.merchantBlocks.list(ownerId),
    ]);
    const blockedKeys = new Set(blocked.map((item) => nameKey(item.merchant)));
    const subscriptions = detectSubscriptions(rows, this.ctx.clock.now())
      .map((item) => ({ ...item, blocked: blockedKeys.has(nameKey(item.merchant)) }))
      .sort((a, b) => b.yearlyCents - a.yearlyCents);
    const active = subscriptions.filter((item) => !item.blocked);
    return { subscriptions, yearlyCents: active.reduce((sum, item) => sum + item.yearlyCents, 0) };
  }
}

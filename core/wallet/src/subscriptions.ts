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

/** Dos cargos más juntos que esto son el mismo, cobrado dos veces. */
const REPEAT_DAYS = 3;

const daysBetween = (later: CardCharge, earlier: CardCharge) =>
  (later.at.getTime() - earlier.at.getTime()) / DAY_MS;

const rhythmOf = (later?: CardCharge, earlier?: CardCharge) =>
  later &&
  earlier &&
  RHYTHMS.find(({ days, slack }) => Math.abs(daysBetween(later, earlier) - days) <= slack);

/** Los cargos por comercio e importe, sin contar dos veces uno repetido a los pocos días. */
function seriesOf(charges: CardCharge[]): CardCharge[][] {
  const groups = new Map<string, CardCharge[]>();
  for (const charge of charges) {
    const key = `${nameKey(charge.merchant)}:${charge.amountCents}`;
    const series = groups.get(key) ?? [];
    const newer = series.at(-1);
    if (!newer || daysBetween(newer, charge) > REPEAT_DAYS) series.push(charge);
    groups.set(key, series);
  }
  return [...groups.values()];
}

/**
 * Suscripciones entre los cargos con tarjeta (BAN-08): el mismo comercio cobra el mismo importe al
 * menos dos veces y a un ritmo semanal o mensual, y el siguiente cargo aún no se ha pasado de fecha.
 * Un cargo con otro importe que llega cuando tocaba el siguiente es la misma suscripción, que ha
 * cambiado de precio. Los cargos llegan del más reciente al más antiguo.
 */
export function detectSubscriptions(
  charges: CardCharge[],
  now: Date,
): Omit<Subscription, 'blocked'>[] {
  const series = seriesOf(charges);
  const regular = series.filter(([last, previous]) => rhythmOf(last, previous));
  const repriced = new Map<CardCharge[], CardCharge[]>();
  for (const group of series) {
    const oldest = group.at(-1)!;
    const before = regular.find(
      (other) =>
        other !== group &&
        !repriced.has(other) &&
        nameKey(other[0]!.merchant) === nameKey(oldest.merchant) &&
        rhythmOf(oldest, other[0]) === rhythmOf(other[0], other[1]),
    );
    if (before && !regular.includes(group)) repriced.set(before, group);
  }
  return regular.flatMap((group) => {
    const rhythm = rhythmOf(group[0], group[1])!;
    const [last] = (repriced.get(group) ?? group) as [CardCharge];
    const day = dayOf(last.at);
    const nextOn =
      rhythm.every === 'mensual'
        ? nextMonthDay(day, Number(day.slice(8)))
        : addDays(day, rhythm.days);
    // El cargo que tocaba no llegó: la suscripción ya no está.
    if (addDays(nextOn, rhythm.slack) < dayOf(now)) return [];
    return [
      {
        merchant: last.merchant,
        amountCents: last.amountCents,
        ...(repriced.has(group) && { previousCents: group[0]!.amountCents }),
        every: rhythm.every,
        lastAt: last.at.toISOString(),
        nextOn,
        yearlyCents: last.amountCents * rhythm.perYear,
      },
    ];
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

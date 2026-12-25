import type { Subscription, SubscriptionList } from '@lumen/contracts';
import { and, desc, eq, gte } from 'drizzle-orm';
import type { AccountService } from './accounts';
import { addDays, dayOf, idFrom } from './calendar';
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

/**
 * Suscripciones entre los cargos con tarjeta (BAN-08): el mismo comercio cobra el mismo importe al
 * menos dos veces y a un ritmo semanal o mensual, y el siguiente cargo aún no se ha pasado de fecha. Los cargos llegan
 * del más reciente al más antiguo.
 */
export function detectSubscriptions(
  charges: CardCharge[],
  now: Date,
): Omit<Subscription, 'blocked'>[] {
  const groups = new Map<string, CardCharge[]>();
  for (const charge of charges) {
    const key = `${nameKey(charge.merchant)}:${charge.amountCents}`;
    groups.set(key, [...(groups.get(key) ?? []), charge]);
  }
  return [...groups.values()].flatMap(([last, previous]) => {
    if (!last || !previous) return [];
    const gapDays = (last.at.getTime() - previous.at.getTime()) / DAY_MS;
    const rhythm = RHYTHMS.find(({ days, slack }) => Math.abs(gapDays - days) <= slack);
    if (!rhythm) return [];
    const nextOn = addDays(dayOf(last.at), rhythm.days);
    // El cargo que tocaba no llegó: la suscripción ya no está.
    if (addDays(nextOn, rhythm.slack) < dayOf(now)) return [];
    return [
      {
        merchant: last.merchant,
        amountCents: last.amountCents,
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

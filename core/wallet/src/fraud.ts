import {
  FRAUD_HOLD_MINUTES,
  FRAUD_NEW_PAYEES_MAX,
  FRAUD_WINDOW_MINUTES,
  LumenError,
  SPENDING_LIMITS,
  STAFF_CALL_MINUTES,
  type BankSecurity,
} from '@lumen/contracts';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { WalletContext } from './context';
import type { AccountRow } from './ledger';
import { paymentHolds, staffCalls, transfers } from './schema';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Lo que cuenta para los topes: dinero que sale hacia otras personas o hacia otros bancos. */
const OUTGOING = ['pago', 'transferencia'] as const;

/**
 * Seguridad de la cuenta (BAN-31, BAN-32): para los envíos cuando el patrón es de fraude y dice si
 * una llamada es de verdad del equipo de LUMEN. La regla de fraude solo mira a quién se paga y
 * cuándo; no lee conceptos.
 */
export class FraudGuard {
  constructor(private readonly ctx: WalletContext) {}

  private async hold(ownerId: string) {
    const [hold] = await this.ctx.db
      .select({ until: paymentHolds.until, clearedAt: paymentHolds.clearedAt })
      .from(paymentHolds)
      .where(eq(paymentHolds.ownerId, ownerId));
    return hold;
  }

  private async heldUntil(ownerId: string): Promise<Date | null> {
    const hold = await this.hold(ownerId);
    return hold && hold.until > this.ctx.clock.now() ? hold.until : null;
  }

  /**
   * Topes de envío (SEG-72): lo ya enviado en las últimas 24 horas y en los últimos 30 días, más
   * este importe, no puede pasar del tope. Frena vaciar una cuenta de golpe con una sesión robada.
   */
  async assertWithinLimits(from: AccountRow, amountCents: number): Promise<void> {
    const { dailyCents, monthlyCents } = this.ctx.limits ?? SPENDING_LIMITS;
    const now = this.ctx.clock.now().getTime();
    const sent = async (sinceMs: number) => {
      const [row] = await this.ctx.db
        .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
        .from(transfers)
        .where(
          and(
            eq(transfers.debitAccountId, from.id),
            inArray(transfers.kind, [...OUTGOING]),
            gte(transfers.createdAt, new Date(sinceMs)),
          ),
        );
      return Number(row?.total ?? 0);
    };
    const [day, month] = await Promise.all([sent(now - DAY_MS), sent(now - 30 * DAY_MS)]);
    if (day + amountCents > dailyCents || month + amountCents > monthlyCents)
      throw new LumenError('SPENDING_LIMIT');
  }

  /** Con los envíos parados no sale dinero hacia otras personas ni hacia otros bancos. */
  async assertFree(ownerId: string): Promise<void> {
    if (await this.heldUntil(ownerId)) throw new LumenError('PAYMENTS_HELD');
  }

  /**
   * Antes de pagar a una persona. Si ya se ha pagado hace poco a varias personas nuevas y esta
   * también lo es, los envíos se paran y este pago no sale.
   */
  async beforePayment(from: AccountRow, to: AccountRow): Promise<void> {
    const now = this.ctx.clock.now();
    const hold = await this.hold(from.ownerId!);
    if (hold && hold.until > now) throw new LumenError('PAYMENTS_HELD');
    // Lo pagado antes de que la persona dijera «he sido yo» ya no cuenta.
    const since = new Date(
      Math.max(now.getTime() - FRAUD_WINDOW_MINUTES * MINUTE_MS, hold?.clearedAt?.getTime() ?? 0),
    );
    const paid = (when: ReturnType<typeof and>) =>
      this.ctx.db
        .selectDistinct({ accountId: transfers.creditAccountId })
        .from(transfers)
        .where(and(eq(transfers.debitAccountId, from.id), eq(transfers.kind, 'pago'), when));
    const [recent, known] = await Promise.all([
      paid(gte(transfers.createdAt, since)),
      paid(lt(transfers.createdAt, since)),
    ]);
    const knownIds = new Set(known.map((row) => row.accountId));
    const fresh = recent.filter((row) => !knownIds.has(row.accountId));
    const isNew = !knownIds.has(to.id) && !fresh.some((row) => row.accountId === to.id);
    if (!isNew || fresh.length < FRAUD_NEW_PAYEES_MAX) return;
    const until = new Date(now.getTime() + FRAUD_HOLD_MINUTES * MINUTE_MS);
    await this.ctx.db
      .insert(paymentHolds)
      .values({ ownerId: from.ownerId!, until, createdAt: now })
      .onConflictDoUpdate({
        target: paymentHolds.ownerId,
        set: { until, createdAt: now, clearedAt: null },
      });
    throw new LumenError('PAYMENTS_HELD');
  }

  /** «He sido yo»: la persona, con su sesión, vuelve a permitir los envíos. */
  async release(ownerId: string): Promise<void> {
    const now = this.ctx.clock.now();
    await this.ctx.db
      .update(paymentHolds)
      .set({ until: now, clearedAt: now })
      .where(eq(paymentHolds.ownerId, ownerId));
  }

  /** El equipo de LUMEN avisa de que va a llamar: la app lo confirma durante unos minutos. */
  async announceCall(ownerId: string): Promise<void> {
    const startedAt = this.ctx.clock.now();
    const until = new Date(startedAt.getTime() + STAFF_CALL_MINUTES * MINUTE_MS);
    await this.ctx.db
      .insert(staffCalls)
      .values({ ownerId, startedAt, until })
      .onConflictDoUpdate({ target: staffCalls.ownerId, set: { startedAt, until } });
  }

  async state(ownerId: string): Promise<BankSecurity> {
    const [held, [call]] = await Promise.all([
      this.heldUntil(ownerId),
      this.ctx.db
        .select({ startedAt: staffCalls.startedAt })
        .from(staffCalls)
        .where(
          and(eq(staffCalls.ownerId, ownerId), sql`${staffCalls.until} > ${this.ctx.clock.now()}`),
        ),
    ]);
    return {
      heldUntil: held?.toISOString() ?? null,
      staffCallSince: call?.startedAt.toISOString() ?? null,
    };
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(paymentHolds).where(eq(paymentHolds.ownerId, ownerId));
    await this.ctx.db.delete(staffCalls).where(eq(staffCalls.ownerId, ownerId));
  }
}

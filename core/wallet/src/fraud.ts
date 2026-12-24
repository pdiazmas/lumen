import {
  FRAUD_HOLD_MINUTES,
  FRAUD_NEW_PAYEES_MAX,
  FRAUD_WINDOW_MINUTES,
  LumenError,
  STAFF_CALL_MINUTES,
  type BankSecurity,
} from '@lumen/contracts';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { WalletContext } from './context';
import type { AccountRow } from './ledger';
import { paymentHolds, staffCalls, transfers } from './schema';

const MINUTE_MS = 60_000;
/** Lo que cuenta para los topes: dinero que sale hacia otras personas o hacia otros bancos. */

/**
 * Seguridad de la cuenta (BAN-31, BAN-32): para los envíos cuando el patrón es de fraude y dice si
 * una llamada es de verdad del equipo de LUMEN. La regla de fraude solo mira a quién se paga y
 * cuándo; no lee conceptos.
 */
export class FraudGuard {
  constructor(private readonly ctx: WalletContext) {}

  private async hold(ownerId: string) {
    const [hold] = await this.ctx.db
      .select({
        until: paymentHolds.until,
        createdAt: paymentHolds.createdAt,
        clearedAt: paymentHolds.clearedAt,
      })
      .from(paymentHolds)
      .where(eq(paymentHolds.ownerId, ownerId));
    return hold;
  }

  /** Los envíos parados ahora mismo: desde cuándo y hasta cuándo. */
  async activeHold(ownerId: string): Promise<{ since: Date; until: Date } | null> {
    const hold = await this.hold(ownerId);
    return hold && hold.until > this.ctx.clock.now()
      ? { since: hold.createdAt, until: hold.until }
      : null;
  }

  /** Con los envíos parados no sale dinero hacia otras personas ni hacia otros bancos. */
  async assertFree(ownerId: string): Promise<void> {
    if (await this.activeHold(ownerId)) throw new LumenError('PAYMENTS_HELD');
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
      this.activeHold(ownerId),
      this.ctx.db
        .select({ startedAt: staffCalls.startedAt })
        .from(staffCalls)
        .where(
          and(eq(staffCalls.ownerId, ownerId), sql`${staffCalls.until} > ${this.ctx.clock.now()}`),
        ),
    ]);
    return {
      heldUntil: held?.until.toISOString() ?? null,
      staffCallSince: call?.startedAt.toISOString() ?? null,
    };
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(paymentHolds).where(eq(paymentHolds.ownerId, ownerId));
    await this.ctx.db.delete(staffCalls).where(eq(staffCalls.ownerId, ownerId));
  }
}

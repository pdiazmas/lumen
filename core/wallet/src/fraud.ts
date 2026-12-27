import {
  FRAUD_HOLD_MINUTES,
  FRAUD_NEW_PAYEES_MAX,
  FRAUD_WINDOW_MINUTES,
  LumenError,
  NEW_PAYEE_NOTICE_CENTS,
  STAFF_CALL_MINUTES,
  type BankSecurity,
  type MovementKind,
} from '@lumen/contracts';
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  like,
  lt,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import {
  accounts,
  paymentHolds,
  scheduledPayments,
  sepaTransfers,
  staffCalls,
  transfers,
} from './schema';

const MINUTE_MS = 60_000;
/** Envíos: dinero que la persona manda a otra o a otro banco. */
export const SENDINGS: MovementKind[] = ['pago', 'transferencia'];
/** Lo que cuenta para los topes: también lo pagado en otro pilar, que acaba en la cuenta de alguien. */
export const OUTFLOWS: MovementKind[] = [...SENDINGS, 'compra'];
/** Origen de lo que paga un pago programado: ya pasó por la regla al programarlo. */
export const SCHEDULED_ORIGIN = 'programado:';

/** Un envío a punto de salir: de qué cuenta y hacia qué cuenta o IBAN. */
export interface Outflow {
  ownerId: string;
  accountId: string;
  payee: string;
}

/** El envío que hace saltar la regla. Quien abre la transacción apunta la parada al deshacerla. */
export class SuspiciousPayment extends LumenError {
  constructor(readonly ownerId: string) {
    super('PAYMENTS_HELD');
  }
}

/**
 * Seguridad de la cuenta (BAN-31, BAN-32): para los envíos cuando el patrón es de fraude y dice si
 * una llamada es de verdad del equipo de LUMEN. La regla de fraude solo mira a quién se paga y
 * cuándo; no lee conceptos.
 */
export class FraudGuard {
  constructor(private readonly ctx: WalletContext) {}

  private async current(ownerId: string, db: WalletDb | WalletTx) {
    const [hold] = await db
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
  async activeHold(
    ownerId: string,
    db: WalletDb | WalletTx = this.ctx.db,
  ): Promise<{ since: Date; until: Date } | null> {
    const hold = await this.current(ownerId, db);
    return hold && hold.until > this.ctx.clock.now()
      ? { since: hold.createdAt, until: hold.until }
      : null;
  }

  /** Con los envíos parados no sale dinero hacia otras personas, otros bancos ni otros pilares. */
  async assertFree(ownerId: string, db: WalletDb | WalletTx): Promise<void> {
    if (await this.activeHold(ownerId, db)) throw new LumenError('PAYMENTS_HELD');
  }

  /**
   * Antes de un envío o de programar uno, con la cuenta ya bloqueada: así varios a la vez no se
   * cuelan. Si hace poco se ha enviado a varios destinos nuevos y este también lo es, no sale y los
   * envíos se paran. Cuentan igual los pagos, las transferencias a un IBAN y lo que se programa.
   */
  async screen(tx: WalletTx, { ownerId, accountId, payee }: Outflow): Promise<void> {
    await this.assertFree(ownerId, tx);
    const windowStart = this.ctx.clock.now().getTime() - FRAUD_WINDOW_MINUTES * MINUTE_MS;
    // Lo enviado antes de que la persona dijera «he sido yo» ya no cuenta.
    const clearedAt = (await this.current(ownerId, tx))?.clearedAt?.getTime() ?? 0;
    const since = new Date(Math.max(windowStart, clearedAt));
    const recent = await this.payeesSince(tx, ownerId, accountId, since);
    recent.add(payee);
    // Casi siempre se acaba aquí, sin mirar todo lo que la cuenta ha enviado alguna vez.
    if (recent.size <= FRAUD_NEW_PAYEES_MAX) return;
    const known = await this.knownBefore(tx, accountId, since, [...recent]);
    if (!known.has(payee) && recent.size - known.size > FRAUD_NEW_PAYEES_MAX) {
      throw new SuspiciousPayment(ownerId);
    }
  }

  /** A quién se envía: la cuenta de LUMEN o, si el dinero sale a otro banco, el IBAN. */
  private readonly payeeOf = sql<string>`case when ${accounts.system} is null then ${transfers.creditAccountId}::text else ${sepaTransfers.iban} end`;

  private sentFrom(accountId: string, extra: SQL | undefined) {
    return and(eq(transfers.debitAccountId, accountId), inArray(transfers.kind, SENDINGS), extra);
  }

  private sendings(tx: WalletDb | WalletTx, accountId: string, extra: SQL | undefined) {
    return tx
      .selectDistinct({ payee: this.payeeOf })
      .from(transfers)
      .innerJoin(accounts, eq(accounts.id, transfers.creditAccountId))
      .leftJoin(sepaTransfers, eq(sepaTransfers.transferId, transfers.id))
      .where(this.sentFrom(accountId, extra));
  }

  /** Lo que no salió de un pago programado. */
  private readonly byHand = or(
    isNull(transfers.origin),
    not(like(transfers.origin, `${SCHEDULED_ORIGIN}%`)),
  );

  /**
   * Lo enviado desde una fecha a quien nunca se había enviado nada, si ya suma un importe que
   * importa: el envío con el que llegó a él y el total hasta entonces. Quien no haya sido se entera
   * (R7A-02).
   */
  async newPayees(accountId: string, since: Date) {
    const rows = await this.ctx.db
      .select({
        id: transfers.id,
        payee: this.payeeOf,
        amountCents: transfers.amountCents,
        at: transfers.createdAt,
      })
      .from(transfers)
      .innerJoin(accounts, eq(accounts.id, transfers.creditAccountId))
      .leftJoin(sepaTransfers, eq(sepaTransfers.transferId, transfers.id))
      .where(this.sentFrom(accountId, and(gte(transfers.id, idFrom(since)), this.byHand)))
      .orderBy(asc(transfers.id));
    const sent = new Map<string, number>();
    const reached = rows.flatMap((row) => {
      const before = sent.get(row.payee) ?? 0;
      const amountCents = before + row.amountCents;
      sent.set(row.payee, amountCents);
      const reaches = before < NEW_PAYEE_NOTICE_CENTS && amountCents >= NEW_PAYEE_NOTICE_CENTS;
      return reaches ? [{ ...row, amountCents }] : [];
    });
    if (!reached.length) return [];
    const payees = reached.map(({ payee }) => payee);
    const known = await this.knownBefore(this.ctx.db, accountId, since, payees);
    return reached.filter(({ payee }) => !known.has(payee));
  }

  private async payeesSince(tx: WalletTx, ownerId: string, accountId: string, since: Date) {
    const sent = await this.sendings(
      tx,
      accountId,
      and(gte(transfers.id, idFrom(since)), this.byHand),
    );
    const planned = await tx
      .selectDistinct({ payee: sql<string>`${accounts.id}::text` })
      .from(scheduledPayments)
      .innerJoin(accounts, eq(accounts.ownerId, scheduledPayments.payeeId))
      .where(and(eq(scheduledPayments.ownerId, ownerId), gte(scheduledPayments.createdAt, since)));
    return new Set([...sent, ...planned].map((row) => row.payee));
  }

  private async knownBefore(
    tx: WalletDb | WalletTx,
    accountId: string,
    since: Date,
    payees: string[],
  ) {
    const rows = await this.sendings(
      tx,
      accountId,
      and(lt(transfers.id, idFrom(since)), inArray(this.payeeOf, payees)),
    );
    return new Set(rows.map((row) => row.payee));
  }

  /** Para los envíos un rato. Se apunta fuera de la transacción del envío, que se ha deshecho. */
  async hold(ownerId: string): Promise<void> {
    const createdAt = this.ctx.clock.now();
    const until = new Date(createdAt.getTime() + FRAUD_HOLD_MINUTES * MINUTE_MS);
    await this.ctx.db
      .insert(paymentHolds)
      .values({ ownerId, until, createdAt })
      .onConflictDoUpdate({
        target: paymentHolds.ownerId,
        set: { until, createdAt, clearedAt: null },
      });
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
        .where(and(eq(staffCalls.ownerId, ownerId), gt(staffCalls.until, this.ctx.clock.now()))),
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

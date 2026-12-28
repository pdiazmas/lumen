import {
  CASHBACK_MATURITY_HOURS,
  CASHBACK_PERCENT,
  CASHBACK_SHOP_MATURITY_DAYS,
  LumenError,
  type Cashback,
  type Movement,
} from '@lumen/contracts';
import { and, eq, lt, or, sql } from 'drizzle-orm';
import { alias, type PgColumn } from 'drizzle-orm/pg-core';
import type { AccountService } from './accounts';
import { idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { transfers } from './schema';

const HOUR_MS = 3600_000;
const refunds = alias(transfers, 'refunds');

/**
 * Cashback (BAN-21): el 1 % de lo pagado en los pilares (de la Tienda, sin el envío), neto de devoluciones, cuando el
 * cobro ya no suele admitir devolución. Se abona al pedirlo, en un solo asiento. Lo paga LUMEN: sale de la cuenta `exterior`, como una recarga.
 */
export class CashbackService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /**
   * Lo pendiente: el 1 % de todo lo cobrado y no devuelto que ya ha madurado, menos lo abonado hasta
   * hoy. Así, si algo se devuelve después de dar su cashback, el siguiente abono lo descuenta.
   */
  private async totals(account: AccountRow, db: WalletDb | WalletTx = this.ctx.db) {
    const olderThan = (hours: number) =>
      lt(transfers.id, idFrom(new Date(this.ctx.clock.now().getTime() - hours * HOUR_MS)));
    const mature = and(
      eq(transfers.debitAccountId, account.id),
      eq(transfers.kind, 'compra'),
      or(
        and(eq(transfers.origin, 'comida'), olderThan(CASHBACK_MATURITY_HOURS)),
        // La Tienda admite devoluciones semanas después (y lo anterior a 0009 no dice su pilar).
        olderThan(CASHBACK_SHOP_MATURITY_DAYS * 24),
      ),
    );
    const total = { cents: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` };
    const rewarded = (from: { rewardCents: PgColumn; amountCents: PgColumn }) => ({
      cents: sql<string>`coalesce(sum(coalesce(${from.rewardCents}, ${from.amountCents})), 0)`,
    });
    const [charged] = await db.select(rewarded(transfers)).from(transfers).where(mature);
    const [returned] = await db
      .select(rewarded(refunds))
      .from(transfers)
      .innerJoin(refunds, eq(refunds.refundOf, transfers.id))
      .where(mature);
    const [earned] = await db
      .select(total)
      .from(transfers)
      .where(and(eq(transfers.creditAccountId, account.id), eq(transfers.kind, 'cashback')));
    const netCents = Number(charged!.cents) - Number(returned!.cents);
    const earnedCents = Number(earned!.cents);
    const dueCents = Math.floor((netCents * CASHBACK_PERCENT) / 100);
    return { pendingCents: Math.max(0, dueCents - earnedCents), earnedCents };
  }

  async summary(ownerId: string): Promise<Cashback> {
    return this.totals(await this.accounts.require(ownerId));
  }

  /** Abona lo pendiente. Repetir la clave devuelve el mismo abono; sin nada pendiente, CONFLICT. */
  async claim(ownerId: string, idempotencyKey: string): Promise<Movement> {
    const { account, exterior } = await this.accounts.withExterior(ownerId);
    const row = await this.ledger.run(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const repeated = await this.ledger.find(ownerId, idempotencyKey, tx);
      if (repeated) {
        if (repeated.kind !== 'cashback') throw new LumenError('CONFLICT');
        return repeated;
      }
      const { pendingCents } = await this.totals(account, tx);
      if (!pendingCents) throw new LumenError('CONFLICT');
      return this.ledger.post(tx, {
        kind: 'cashback',
        initiatorId: ownerId,
        idempotencyKey,
        debit: exterior,
        credit: account,
        amountCents: pendingCents,
        concept: '',
      });
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }
}

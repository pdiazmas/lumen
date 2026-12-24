import {
  CASHBACK_MATURITY_HOURS,
  CASHBACK_PERCENT,
  CASHBACK_SHOP_MATURITY_DAYS,
  LumenError,
  type Cashback,
  type Movement,
} from '@lumen/contracts';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AccountService } from './accounts';
import { idFrom } from './calendar';
import type { WalletContext, WalletDb, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { cashbackClaims, transfers } from './schema';

const HOUR_MS = 3600_000;
const refunds = alias(transfers, 'refunds');

/**
 * Cashback (BAN-21): el 1 % de lo pagado en los pilares, neto de devoluciones, cuando el
 * cobro ya no admite devolución. Se abona al pedirlo, en un solo asiento, y cada cobro lo da una
 * sola vez. Lo paga LUMEN: sale de la cuenta `exterior`, como una recarga.
 */
export class CashbackService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /** Cobros maduros que aún no han dado cashback, con lo que queda de cada uno tras devolver. */
  private async eligible(account: AccountRow, db: WalletDb | WalletTx) {
    const olderThan = (hours: number) =>
      lt(transfers.id, idFrom(new Date(this.ctx.clock.now().getTime() - hours * HOUR_MS)));
    const rows = await db
      .select({
        id: transfers.id,
        netCents: sql<string>`${transfers.amountCents} - coalesce(sum(${refunds.amountCents}), 0)`,
      })
      .from(transfers)
      .leftJoin(cashbackClaims, eq(cashbackClaims.chargeId, transfers.id))
      .leftJoin(refunds, eq(refunds.refundOf, transfers.id))
      .where(
        and(
          eq(transfers.debitAccountId, account.id),
          eq(transfers.kind, 'compra'),
          or(
            and(eq(transfers.origin, 'comida'), olderThan(CASHBACK_MATURITY_HOURS)),
            // La Tienda admite devoluciones semanas después (y lo anterior a 0009 no dice su pilar).
            olderThan(CASHBACK_SHOP_MATURITY_DAYS * 24),
          ),
          isNull(cashbackClaims.chargeId),
        ),
      )
      .groupBy(transfers.id);
    const netCents = rows.reduce((sum, row) => sum + Number(row.netCents), 0);
    return {
      ids: rows.map((row) => row.id),
      cents: Math.floor((netCents * CASHBACK_PERCENT) / 100),
    };
  }

  async summary(ownerId: string): Promise<Cashback> {
    const account = await this.accounts.require(ownerId);
    const [{ cents }, [earned]] = await Promise.all([
      this.eligible(account, this.ctx.db),
      this.ctx.db
        .select({ total: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
        .from(transfers)
        .where(and(eq(transfers.creditAccountId, account.id), eq(transfers.kind, 'cashback'))),
    ]);
    return { pendingCents: cents, earnedCents: Number(earned?.total ?? 0) };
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
      const { ids, cents } = await this.eligible(account, tx);
      if (cents < 1) throw new LumenError('CONFLICT');
      await tx
        .insert(cashbackClaims)
        .values(ids.map((chargeId) => ({ chargeId, ownerId, claimKey: idempotencyKey })));
      return this.ledger.post(tx, {
        kind: 'cashback',
        initiatorId: ownerId,
        idempotencyKey,
        debit: exterior,
        credit: account,
        amountCents: cents,
        concept: '',
      });
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }
}

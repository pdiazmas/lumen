import {
  LumenError,
  type MerchantCharge,
  type MerchantPayout,
  type MerchantRefund,
  type Movement,
} from '@lumen/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { Ledger } from './ledger';
import type { MovementService } from './movements';
import { transfers } from './schema';

/**
 * Cobros de los pilares (BAN-38): Comida, Citas o Trabajo cobran y devuelven por aquí y nunca
 * tocan saldos. Lo cobrado espera en la cuenta `comercios` hasta su liquidación (COM-29).
 */
export class MerchantService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /** Cobra a la cuenta de una persona. Repetir la clave devuelve el mismo cobro. */
  async charge(ownerId: string, input: MerchantCharge): Promise<Movement> {
    const [account, merchants] = await Promise.all([
      this.accounts.requireVerified(ownerId),
      this.accounts.system('comercios'),
    ]);
    const row = await this.ctx.db.transaction((tx) =>
      this.ledger.post(tx, {
        kind: 'compra',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: account,
        credit: merchants,
        amountCents: input.amountCents,
        concept: input.merchant,
      }),
    );
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** El cobro hecho con una clave, para quien necesita saber si llegó a cobrarse (EST-40). */
  async findCharge(ownerId: string, idempotencyKey: string) {
    const row = await this.ledger.find(ownerId, idempotencyKey);
    return row?.kind === 'compra' ? { id: row.id, amountCents: row.amountCents } : null;
  }

  /**
   * Liquida a la cuenta de quien gestiona un comercio lo que se cobró por él (COM-29). Sale de la
   * cuenta `comercios` y nunca más de lo que hay en ella: un cálculo equivocado no crea dinero.
   */
  async payout(payeeId: string, input: MerchantPayout): Promise<Movement> {
    const [account, merchants] = await Promise.all([
      this.accounts.requireVerified(payeeId),
      this.accounts.system('comercios'),
    ]);
    const row = await this.ctx.db.transaction((tx) =>
      this.ledger.post(tx, {
        kind: 'liquidacion',
        covered: true,
        initiatorId: payeeId,
        idempotencyKey: input.idempotencyKey,
        debit: merchants,
        credit: account,
        amountCents: input.amountCents,
        concept: input.merchant,
      }),
    );
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** Devuelve un cobro, entero o en parte. Nunca se devuelve más de lo que se cobró. */
  async refund(ownerId: string, input: MerchantRefund): Promise<Movement> {
    const [account, merchants] = await Promise.all([
      this.accounts.require(ownerId),
      this.accounts.system('comercios'),
    ]);
    const row = await this.ctx.db.transaction(async (tx) => {
      // El cobro se bloquea para que dos devoluciones a la vez no sumen más que él.
      const [charge] = await tx
        .select()
        .from(transfers)
        .where(
          and(
            eq(transfers.id, input.movementId),
            eq(transfers.kind, 'compra'),
            eq(transfers.debitAccountId, account.id),
          ),
        )
        .for('update');
      if (!charge) throw new LumenError('NOT_FOUND');
      const repeated = await this.ledger.find(ownerId, input.idempotencyKey, tx);
      if (!repeated) {
        const [{ refunded } = { refunded: '0' }] = await tx
          .select({ refunded: sql<string>`coalesce(sum(${transfers.amountCents}), 0)` })
          .from(transfers)
          .where(eq(transfers.refundOf, charge.id));
        if (Number(refunded) + input.amountCents > charge.amountCents) {
          throw new LumenError('CONFLICT');
        }
      }
      return this.ledger.post(tx, {
        kind: 'reembolso',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: merchants,
        credit: account,
        amountCents: input.amountCents,
        concept: charge.concept,
        refundOf: charge.id,
      });
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }
}

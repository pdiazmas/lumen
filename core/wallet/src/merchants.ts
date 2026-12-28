import {
  LumenError,
  type MerchantCharge,
  type MerchantPayout,
  type MerchantRefund,
  type Movement,
} from '@lumen/contracts';
import { createHash } from 'node:crypto';
import type { AccountService } from './accounts';
import type { WalletTx } from './context';
import type { Ledger } from './ledger';
import type { MovementService } from './movements';

/**
 * Clave calculada a partir de otra, siempre la misma, con forma de UUID de versión 8 (la reservada
 * para los que se calculan).
 */
function derivedKey(use: string, key: string): string {
  const hash = createHash('sha256').update(`${use}:${key}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/** Pilar que cobra: queda en el asiento y la misma clave desde otro pilar es otra operación. */
export type MerchantOrigin = 'comida' | 'tienda';

/**
 * Cobros de los pilares (BAN-38): Comida, Citas o Trabajo cobran y devuelven por aquí y nunca
 * tocan saldos. Lo cobrado espera en la cuenta `comercios` hasta su liquidación (COM-29).
 */
export class MerchantService {
  constructor(
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
  ) {}

  /**
   * Cobra a la cuenta de una persona. Repetir la clave devuelve el mismo cobro, salvo que ya se
   * haya devuelto algo de él: un cobro devuelto no paga otro pedido.
   */
  async charge(ownerId: string, input: MerchantCharge, origin: MerchantOrigin): Promise<Movement> {
    // Un cobro que ya se hizo se dice aunque entre medias haya llegado una medida.
    const done = await this.ledger.find(ownerId, input.idempotencyKey);
    const [account, merchants] = await Promise.all([
      done ? this.accounts.require(ownerId) : this.accounts.requireVerified(ownerId),
      this.accounts.system('comercios'),
    ]);
    const row = await this.ledger.run(async (tx) => {
      const charge = await this.ledger.post(tx, {
        kind: 'compra',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: account,
        credit: merchants,
        amountCents: input.amountCents,
        rewardCents: input.rewardCents,
        concept: input.merchant,
        origin,
      });
      if ((await this.ledger.refundedCents(charge.id, tx)) > 0) throw new LumenError('CONFLICT');
      return charge;
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** El cobro hecho con una clave, para quien necesita saber si llegó a cobrarse (EST-40). */
  async findCharge(ownerId: string, idempotencyKey: string, origin: MerchantOrigin) {
    const row = await this.ledger.find(ownerId, idempotencyKey);
    // Los cobros anteriores a la migración 0009 no dicen de qué pilar son.
    const own = row?.kind === 'compra' && (row.origin ?? origin) === origin;
    return own ? { id: row.id, amountCents: row.amountCents } : null;
  }

  /**
   * Liquida a la cuenta de quien gestiona un comercio lo que se cobró por él (COM-29). Sale de la
   * cuenta `comercios` y nunca más de lo que hay en ella: un cálculo equivocado no crea dinero. La
   * comisión de LUMEN sale en la misma transacción hacia `comisiones`, y se repite con la misma clave.
   */
  async payout(payeeId: string, input: MerchantPayout): Promise<Movement> {
    const [account, merchants, fees] = await Promise.all([
      this.accounts.require(payeeId),
      this.accounts.system('comercios'),
      this.accounts.system('comisiones'),
    ]);
    const row = await this.ledger.run(async (tx) => {
      const idempotencyKey = await this.payoutKey(payeeId, input.idempotencyKey, tx);
      const paid = { covered: true, debit: merchants, idempotencyKey } as const;
      const payout = await this.ledger.post(tx, {
        ...paid,
        kind: 'liquidacion',
        initiatorId: payeeId,
        credit: account,
        amountCents: input.amountCents,
        concept: input.merchant,
      });
      if (input.feeCents) {
        await this.ledger.post(tx, {
          ...paid,
          kind: 'comision',
          initiatorId: merchants.id,
          credit: fees,
          amountCents: input.feeCents,
          concept: '',
          origin: `liquidacion:${payout.id}`,
        });
      }
      return payout;
    });
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }

  /** La clave de un ingreso, con el mismo cuidado que `refundKey`: quien vende también la conoce. */
  private async payoutKey(payeeId: string, key: string, tx: WalletTx): Promise<string> {
    const used = await this.ledger.find(payeeId, key, tx);
    return !used || used.kind === 'liquidacion' ? key : derivedKey('liquidacion', key);
  }

  /**
   * La clave con la que se escribe una devolución. La que manda el pilar sale de un identificador que
   * quien paga conoce: si la gastó en otra operación, la devolución usa otra, siempre la misma, y no
   * se queda sin hacer (R7A-06).
   */
  private async refundKey(ownerId: string, key: string, tx: WalletTx): Promise<string> {
    const used = await this.ledger.find(ownerId, key, tx);
    return !used || used.refundOf ? key : derivedKey('devolucion', key);
  }

  /**
   * Devuelve un cobro, entero o en parte. Nunca se devuelve más de lo que se cobró. Si quien pagó ya
   * no tiene cuenta, el dinero espera en `sin-titular`.
   */
  async refund(ownerId: string, input: MerchantRefund): Promise<Movement> {
    const [account, merchants, unclaimed] = await Promise.all([
      this.accounts.everOf(ownerId),
      this.accounts.system('comercios'),
      this.accounts.system('sin-titular'),
    ]);
    const row = await this.ledger.run(async (tx) =>
      this.ledger.refund(tx, {
        chargeId: input.movementId,
        kind: 'compra',
        idempotencyKey: await this.refundKey(ownerId, input.idempotencyKey, tx),
        account,
        from: merchants,
        unclaimed,
        amountCents: input.amountCents,
        rewardCents: input.rewardCents,
      }),
    );
    const [movement] = await this.movements.hydrate(account, [row]);
    return movement!;
  }
}

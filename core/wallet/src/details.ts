import type { MovementDetails } from '@lumen/contracts';
import type { AccountService } from './accounts';
import type { DirectDebitService } from './debits';
import type { DisputeService } from './disputes';
import type { MerchantBlockService } from './merchant-blocks';
import type { Ledger } from './ledger';
import type { MovementService } from './movements';
import type { SepaService } from './sepa';

/** Lo que un movimiento enseña solo al abrirlo (BAN-02): se pide aparte para no cargar las listas. */
export class MovementDetailService {
  constructor(
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
    private readonly sepa: SepaService,
    private readonly disputes: DisputeService,
    private readonly merchantBlocks: MerchantBlockService,
    private readonly debits: DirectDebitService,
  ) {}

  /** De una devolución propia, el movimiento que devuelve. */
  async chargeOf(ownerId: string, movementId: string): Promise<string | null> {
    await this.movements.get(ownerId, movementId);
    return this.ledger.chargeOf(movementId);
  }

  async get(ownerId: string, movementId: string): Promise<MovementDetails> {
    const [account, movement] = await Promise.all([
      this.accounts.require(ownerId),
      this.movements.get(ownerId, movementId),
    ]);
    const byCard = movement.kind === 'tarjeta';
    const [transfer, dispute, merchantBlocked, debit, refundedCents] = await Promise.all([
      this.sepa.detailsOf(ownerId, movementId),
      byCard ? this.disputes.of(ownerId, movementId) : null,
      byCard && this.merchantBlocks.isBlocked(ownerId, movement.concept),
      this.debits.stateOf(account.id, movementId),
      movement.kind === 'compra' ? this.ledger.refundedCents(movementId) : 0,
    ]);
    return {
      transfer,
      dispute,
      merchantBlocked,
      debit,
      ...(refundedCents && { refundedCents }),
    };
  }
}

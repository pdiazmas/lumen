import {
  EXTERIOR_WAIT_DAYS,
  LumenError,
  type Beneficiary,
  type Movement,
  type SepaTransferCreate,
} from '@lumen/contracts';
import { desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { FraudGuard } from './fraud';
import type { Ledger } from './ledger';
import type { MovementService } from './movements';
import { isValidIban } from './sandbox';
import { accounts, sepaTransfers } from './schema';

const BENEFICIARIES_SHOWN = 10;
const DAY_MS = 86_400_000;
/** Transferencias recientes que se miran para sacar los beneficiarios. */
const RECENT_WINDOW = 50;

/**
 * Transferencias a un IBAN (BAN-10). Si el IBAN es de otra cuenta de LUMEN el dinero entra en ella;
 * si no, sale al exterior por la entidad socia (en desarrollo, el banco simulado).
 */
export class SepaService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly ledger: Ledger,
    private readonly movements: MovementService,
    private readonly fraud: FraudGuard,
  ) {}

  async send(ownerId: string, input: SepaTransferCreate): Promise<Movement> {
    if (!isValidIban(input.iban)) throw new LumenError('VALIDATION_FAILED');
    const from = await this.accounts.require(ownerId);
    await this.fraud.assertFree(ownerId);
    // A la propia cuenta no hay nada que transferir.
    if (from.iban === input.iban) throw new LumenError('VALIDATION_FAILED');
    const [inside] = await this.ctx.db.select().from(accounts).where(eq(accounts.iban, input.iban));
    const stays = inside && !inside.closedAt;
    if (!stays) this.assertSeasoned(from.openedAt);
    const to = stays ? inside : await this.accounts.exterior();
    const row = await this.ctx.db.transaction(async (tx) => {
      const transfer = await this.ledger.post(tx, {
        kind: 'transferencia',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: from,
        credit: to,
        amountCents: input.amountCents,
        concept: input.beneficiary,
      });
      await tx
        .insert(sepaTransfers)
        .values({
          transferId: transfer.id,
          ownerId,
          iban: input.iban,
          beneficiary: input.beneficiary,
          concept: input.concept,
          instant: input.instant,
        })
        .onConflictDoNothing();
      return transfer;
    });
    const [movement] = await this.movements.hydrate(from, [row]);
    return movement!;
  }

  /** Una cuenta recién abierta aún no transfiere a otros bancos (SEG-72). */
  private assertSeasoned(openedAt: Date): void {
    const days = this.ctx.exteriorWaitDays ?? EXTERIOR_WAIT_DAYS;
    if (this.ctx.clock.now().getTime() < openedAt.getTime() + days * DAY_MS) {
      throw new LumenError('TRANSFER_WAIT');
    }
  }

  /** A quién se ha transferido últimamente, sin repetir IBAN. */
  async beneficiaries(ownerId: string): Promise<Beneficiary[]> {
    const rows = await this.ctx.db
      .select({ iban: sepaTransfers.iban, name: sepaTransfers.beneficiary })
      .from(sepaTransfers)
      .where(eq(sepaTransfers.ownerId, ownerId))
      .orderBy(desc(sepaTransfers.transferId))
      .limit(RECENT_WINDOW);
    const latest = new Map<string, Beneficiary>();
    for (const row of rows) if (!latest.has(row.iban)) latest.set(row.iban, row);
    return [...latest.values()].slice(0, BENEFICIARIES_SHOWN);
  }

  /** Baja de la cuenta: los beneficiarios dejan de estar ligados a la persona. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(sepaTransfers)
      .set({ iban: '', beneficiary: '', concept: '' })
      .where(eq(sepaTransfers.ownerId, ownerId));
  }
}

import {
  EXTERIOR_WAIT_DAYS,
  LumenError,
  type Beneficiary,
  type Movement,
  type SepaTransferCreate,
} from '@lumen/contracts';
import { desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletTx } from './context';
import type { AccountRow, Ledger } from './ledger';
import type { MovementService } from './movements';
import { isValidIban } from './sandbox';

import { sepaTransfers } from './schema';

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
  ) {}

  async send(ownerId: string, input: SepaTransferCreate): Promise<Movement> {
    if (!isValidIban(input.iban)) throw new LumenError('VALIDATION_FAILED');
    const from = await this.accounts.requireVerified(ownerId);
    // A la propia cuenta no hay nada que transferir.
    if (from.iban === input.iban) throw new LumenError('VALIDATION_FAILED');
    const to = await this.destination(from, input.iban);
    const row = await this.ledger.run(async (tx) => {
      const transfer = await this.ledger.post(tx, {
        kind: 'transferencia',
        initiatorId: ownerId,
        idempotencyKey: input.idempotencyKey,
        debit: from,
        credit: to,
        amountCents: input.amountCents,
        // El nombre del beneficiario se puede borrar con la cuenta; el libro, no: vive en su tabla.
        concept: '',
        iban: to.system ? input.iban : undefined,
      });
      const { iban, beneficiary, concept, instant } = input;
      const details = { iban, beneficiary, concept, instant };
      const [added] = await tx
        .insert(sepaTransfers)
        .values({ transferId: transfer.id, ownerId, ...details })
        .onConflictDoNothing()
        .returning();
      if (!added) await this.assertSame(tx, transfer.id, details);
      return transfer;
    });
    const [movement] = await this.movements.hydrate(from, [row]);
    return movement!;
  }

  /** La cuenta de LUMEN de ese IBAN, con las reglas de cualquier pago a una persona, o el exterior. */
  private async destination(from: AccountRow, iban: string): Promise<AccountRow> {
    const inside = await this.accounts.byIban(iban);
    if (!inside) {
      this.assertSeasoned(from.openedAt);
      return this.accounts.exterior();
    }
    const [[owner], blocked] = await Promise.all([
      this.ctx.identity.profiles([inside.ownerId!]),
      this.ctx.identity.isBlockedBetween(from.ownerId!, inside.ownerId!),
    ]);
    if (inside.closedAt || !owner || blocked) throw new LumenError('NOT_FOUND');
    return inside;
  }

  /** La misma clave con otro IBAN, beneficiario o concepto no es un reintento. */
  private async assertSame(
    tx: WalletTx,
    transferId: string,
    details: Pick<SepaTransferCreate, 'iban' | 'beneficiary' | 'concept' | 'instant'>,
  ): Promise<void> {
    const [row] = await tx
      .select()
      .from(sepaTransfers)
      .where(eq(sepaTransfers.transferId, transferId));
    const same =
      row?.iban === details.iban &&
      row.beneficiary === details.beneficiary &&
      row.concept === details.concept &&
      row.instant === details.instant;
    if (!same) throw new LumenError('CONFLICT');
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

  /** Todas las transferencias a un IBAN, para la copia de sus datos (NUC-13). */
  async exportAll(ownerId: string) {
    return this.ctx.db
      .select({
        movementId: sepaTransfers.transferId,
        iban: sepaTransfers.iban,
        beneficiary: sepaTransfers.beneficiary,
        concept: sepaTransfers.concept,
        instant: sepaTransfers.instant,
      })
      .from(sepaTransfers)
      .where(eq(sepaTransfers.ownerId, ownerId))
      .orderBy(desc(sepaTransfers.transferId));
  }

  /** Baja de la cuenta: los beneficiarios dejan de estar ligados a la persona. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db
      .update(sepaTransfers)
      .set({ iban: '', beneficiary: '', concept: '' })
      .where(eq(sepaTransfers.ownerId, ownerId));
  }
}

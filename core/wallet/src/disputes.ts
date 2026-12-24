import {
  DISPUTE_WINDOW_DAYS,
  LumenError,
  type Dispute,
  type DisputeCreate,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import { disputes, transfers } from './schema';

const DAY_MS = 24 * 3600_000;
const DISPUTES_SHOWN = 50;

/**
 * Reclamar un cargo de tarjeta (BAN-33). Solo los cargos con tarjeta propios y recientes; cada
 * cargo se reclama una vez. La resolución la da la entidad socia: aquí queda abierta y a la vista.
 */
export class DisputeService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
  ) {}

  private selection() {
    return this.ctx.db
      .select({
        dispute: disputes,
        merchant: transfers.concept,
        amountCents: transfers.amountCents,
      })
      .from(disputes)
      .innerJoin(transfers, eq(transfers.id, disputes.transferId));
  }

  async list(ownerId: string): Promise<Dispute[]> {
    const rows = await this.selection()
      .where(eq(disputes.ownerId, ownerId))
      .orderBy(desc(disputes.id))
      .limit(DISPUTES_SHOWN);
    return rows.map(({ dispute, merchant, amountCents }) => ({
      id: dispute.id,
      movementId: dispute.transferId,
      merchant,
      amountCents,
      reason: dispute.reason,
      status: dispute.status,
      at: dispute.createdAt.toISOString(),
    }));
  }

  /** Reclamar dos veces el mismo cargo devuelve la reclamación que ya había. */
  async open(ownerId: string, movementId: string, input: DisputeCreate): Promise<Dispute> {
    const account = await this.accounts.require(ownerId);
    const [charge] = await this.ctx.db
      .select()
      .from(transfers)
      .where(
        and(
          eq(transfers.id, movementId),
          eq(transfers.kind, 'tarjeta'),
          eq(transfers.debitAccountId, account.id),
        ),
      );
    // Un cargo ajeno, o que no es de tarjeta, no existe para quien reclama.
    if (!charge) throw new LumenError('NOT_FOUND');
    const now = this.ctx.clock.now();
    if (now.getTime() - charge.createdAt.getTime() > DISPUTE_WINDOW_DAYS * DAY_MS) {
      throw new LumenError('CONFLICT');
    }
    await this.ctx.db
      .insert(disputes)
      .values({
        id: uuidv7(),
        ownerId,
        transferId: charge.id,
        reason: input.reason,
        details: input.details,
        status: 'abierta',
        createdAt: now,
      })
      .onConflictDoNothing();
    return (await this.list(ownerId)).find((item) => item.movementId === movementId)!;
  }

  /** Todas las reclamaciones, con lo que escribió la persona, para la copia de sus datos (NUC-13). */
  async exportAll(ownerId: string) {
    return this.ctx.db
      .select()
      .from(disputes)
      .where(eq(disputes.ownerId, ownerId))
      .orderBy(desc(disputes.id));
  }

  /** Baja de la cuenta: las reclamaciones pierden el texto libre. */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.update(disputes).set({ details: '' }).where(eq(disputes.ownerId, ownerId));
  }
}

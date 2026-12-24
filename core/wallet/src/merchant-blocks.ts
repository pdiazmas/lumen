import { LumenError, MERCHANT_BLOCKS_MAX, type BlockedMerchant } from '@lumen/contracts';
import { and, count, desc, eq } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletTx } from './context';
import { merchantBlocks } from './schema';

/** Un comercio es el mismo aunque cambien las mayúsculas o los espacios de alrededor. */
const keyOf = (merchant: string) => merchant.trim().toLowerCase();

/** Comercios bloqueados (BAN-07): sus cobros con tarjeta se rechazan hasta que se desbloquean. */
export class MerchantBlockService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
  ) {}

  async list(ownerId: string): Promise<BlockedMerchant[]> {
    const rows = await this.ctx.db
      .select()
      .from(merchantBlocks)
      .where(eq(merchantBlocks.ownerId, ownerId))
      .orderBy(desc(merchantBlocks.createdAt));
    return rows.map((row) => ({ merchant: row.merchant, since: row.createdAt.toISOString() }));
  }

  /** Bloquear dos veces el mismo comercio no hace nada. */
  async block(ownerId: string, merchant: string): Promise<void> {
    await this.accounts.require(ownerId);
    const [{ total } = { total: 0 }] = await this.ctx.db
      .select({ total: count() })
      .from(merchantBlocks)
      .where(eq(merchantBlocks.ownerId, ownerId));
    if (total >= MERCHANT_BLOCKS_MAX) throw new LumenError('CONFLICT');
    await this.ctx.db
      .insert(merchantBlocks)
      .values({ ownerId, key: keyOf(merchant), merchant, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async unblock(ownerId: string, merchant: string): Promise<void> {
    await this.ctx.db.delete(merchantBlocks).where(this.match(ownerId, merchant));
  }

  /** Dentro de la autorización de una compra, para decidir con lo último guardado. */
  async isBlocked(tx: WalletTx, ownerId: string, merchant: string): Promise<boolean> {
    const [row] = await tx
      .select({ key: merchantBlocks.key })
      .from(merchantBlocks)
      .where(this.match(ownerId, merchant));
    return !!row;
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(merchantBlocks).where(eq(merchantBlocks.ownerId, ownerId));
  }

  private match(ownerId: string, merchant: string) {
    return and(eq(merchantBlocks.ownerId, ownerId), eq(merchantBlocks.key, keyOf(merchant)));
  }
}

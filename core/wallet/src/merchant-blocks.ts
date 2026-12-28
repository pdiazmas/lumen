import { LumenError, MERCHANT_BLOCKS_MAX, type BlockedMerchant } from '@lumen/contracts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext, WalletDb, WalletTx } from './context';
import { nameKey } from './names';
import { merchantBlocks } from './schema';

/** Comercios bloqueados (BAN-07): sus cobros con tarjeta se rechazan hasta que se desbloquean. */
export class MerchantBlockService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
  ) {}

  private rows(ownerId: string, db: WalletDb | WalletTx = this.ctx.db) {
    return db
      .select()
      .from(merchantBlocks)
      .where(eq(merchantBlocks.ownerId, ownerId))
      .orderBy(desc(merchantBlocks.createdAt));
  }

  /** Las claves con las que está bloqueado un comercio: se compara el nombre, no la clave guardada. */
  private async keysOf(ownerId: string, merchant: string, db: WalletDb | WalletTx) {
    return (await this.rows(ownerId, db))
      .filter((row) => nameKey(row.merchant) === nameKey(merchant))
      .map((row) => row.key);
  }

  async list(ownerId: string): Promise<BlockedMerchant[]> {
    return (await this.rows(ownerId)).map((row) => ({
      merchant: row.merchant,
      since: row.createdAt.toISOString(),
    }));
  }

  /** Bloquear dos veces el mismo comercio no hace nada. */
  async block(ownerId: string, merchant: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await this.accounts.lock(tx, ownerId);
      const blocked = await this.rows(ownerId, tx);
      if (blocked.some((row) => nameKey(row.merchant) === nameKey(merchant))) return;
      if (blocked.length >= MERCHANT_BLOCKS_MAX) throw new LumenError('CONFLICT');
      await tx
        .insert(merchantBlocks)
        .values({ ownerId, key: nameKey(merchant), merchant, createdAt: this.ctx.clock.now() });
    });
  }

  async unblock(ownerId: string, merchant: string): Promise<void> {
    const keys = await this.keysOf(ownerId, merchant, this.ctx.db);
    await this.ctx.db
      .delete(merchantBlocks)
      .where(and(eq(merchantBlocks.ownerId, ownerId), inArray(merchantBlocks.key, keys)));
  }

  /** En la autorización de una compra se mira dentro de su transacción, con lo último guardado. */
  async isBlocked(
    ownerId: string,
    merchant: string,
    db: WalletDb | WalletTx = this.ctx.db,
  ): Promise<boolean> {
    return (await this.keysOf(ownerId, merchant, db)).length > 0;
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(merchantBlocks).where(eq(merchantBlocks.ownerId, ownerId));
  }
}

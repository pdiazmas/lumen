import { LumenError, type BlockedAccount } from '@lumen/contracts';
import { and, desc, eq, or } from 'drizzle-orm';
import { findAccount } from './accounts';
import type { IdentityContext } from './context';
import { accounts, blocks } from './schema';

/** Bloqueo global (NUC-19): una sola relación que respetan todos los pilares. */
export class BlockService {
  constructor(private readonly ctx: IdentityContext) {}

  async block(blockerId: string, blockedId: string): Promise<void> {
    if (blockerId === blockedId)
      throw new LumenError('VALIDATION_FAILED', undefined, [
        { path: 'accountId', message: 'No puedes bloquearte a ti.' },
      ]);
    await findAccount(this.ctx, blockedId);
    await this.ctx.db
      .insert(blocks)
      .values({ blockerId, blockedId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async unblock(blockerId: string, blockedId: string): Promise<void> {
    await this.ctx.db
      .delete(blocks)
      .where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId)));
  }

  async list(blockerId: string): Promise<BlockedAccount[]> {
    const rows = await this.ctx.db
      .select({
        accountId: blocks.blockedId,
        username: accounts.username,
        displayName: accounts.displayName,
        blockedAt: blocks.createdAt,
      })
      .from(blocks)
      .innerJoin(accounts, eq(accounts.id, blocks.blockedId))
      .where(eq(blocks.blockerId, blockerId))
      .orderBy(desc(blocks.createdAt));
    return rows.map((r) => ({ ...r, blockedAt: r.blockedAt.toISOString() }));
  }

  /** Si cualquiera de los dos ha bloqueado al otro, no hay contacto posible en ningún pilar. */
  async isBlockedBetween(a: string, b: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ blockerId: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
          and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /** Cuentas con bloqueo en cualquiera de los dos sentidos: para filtrar listas en los pilares. */
  async blockedIds(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
      .from(blocks)
      .where(or(eq(blocks.blockerId, accountId), eq(blocks.blockedId, accountId)));
    return rows.map((r) => (r.blockerId === accountId ? r.blockedId : r.blockerId));
  }
}

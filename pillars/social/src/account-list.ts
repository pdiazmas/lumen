import { LumenError, RESTRICTED_MAX, type RestrictedList } from '@lumen/contracts';
import { and, desc, eq, or, type SQL } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import type { mutes, restricted } from './schema';

/** Lista privada de cuentas que lleva cada persona (restringidas, silenciadas): nadie sabe que está. */
export class AccountList {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
    private readonly table: typeof restricted | typeof mutes,
  ) {}

  async set(ownerId: string, accountId: string, on: boolean): Promise<void> {
    if (ownerId === accountId) throw new LumenError('VALIDATION_FAILED');
    if (!on) {
      await this.ctx.db.delete(this.table).where(this.pair(ownerId, accountId));
      return;
    }
    await this.follows.visible(ownerId, accountId);
    const total = await this.ctx.db.$count(this.table, this.pair(ownerId));
    if (total >= RESTRICTED_MAX) throw new LumenError('VALIDATION_FAILED');
    await this.ctx.db
      .insert(this.table)
      .values({ ownerId, accountId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async ids(ownerId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: this.table.accountId })
      .from(this.table)
      .where(this.pair(ownerId))
      .orderBy(desc(this.table.createdAt));
    return rows.map((r) => r.id);
  }

  async list(ownerId: string): Promise<RestrictedList> {
    return { accounts: await socialCards(this.ctx, await this.ids(ownerId)) };
  }

  /** Lo que haya entre dos cuentas o, sin la segunda, todo lo de una. */
  async remove(a: string, b?: string): Promise<void> {
    const where = b
      ? or(this.pair(a, b), this.pair(b, a))
      : or(this.pair(a), eq(this.table.accountId, a));
    await this.ctx.db.delete(this.table).where(where);
  }

  private pair(ownerId: string, accountId?: string): SQL {
    return and(
      eq(this.table.ownerId, ownerId),
      accountId ? eq(this.table.accountId, accountId) : undefined,
    )!;
  }
}

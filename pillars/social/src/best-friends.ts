import { LumenError, type BestFriends } from '@lumen/contracts';
import { asc, eq } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { bestFriends } from './schema';

const SUGGESTIONS = 10;

/** Mejores amigos (SOC-03): una lista que solo ve su dueño. */
export class BestFriendsService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
  ) {}

  async get(ownerId: string): Promise<BestFriends> {
    const ids = await this.ids(ownerId);
    const listed = new Set(ids);
    const candidates = await this.follows.followingIds(ownerId, SUGGESTIONS + ids.length);
    const suggestionIds = candidates.filter((id) => !listed.has(id)).slice(0, SUGGESTIONS);
    const found = await socialCards(this.ctx, [...ids, ...suggestionIds]);
    const byId = new Map(found.map((p) => [p.accountId, p]));
    const pick = (list: string[]) => list.flatMap((id) => byId.get(id) ?? []);
    return { friends: pick(ids), suggestions: pick(suggestionIds) };
  }

  /** Sustituye la lista. Solo cuentas activas sin bloqueo de por medio. */
  async set(ownerId: string, accountIds: string[]): Promise<BestFriends> {
    const unique = [...new Set(accountIds)];
    if (unique.includes(ownerId)) throw new LumenError('VALIDATION_FAILED');
    for (const id of unique) await this.follows.visible(ownerId, id);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.delete(bestFriends).where(eq(bestFriends.ownerId, ownerId));
      if (unique.length) {
        await tx
          .insert(bestFriends)
          .values(unique.map((friendId) => ({ ownerId, friendId, createdAt: now })))
          // Dos guardados a la vez no chocan: quedan las de los dos.
          .onConflictDoNothing();
      }
    });
    return this.get(ownerId);
  }

  async ids(ownerId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: bestFriends.friendId })
      .from(bestFriends)
      .where(eq(bestFriends.ownerId, ownerId))
      .orderBy(asc(bestFriends.createdAt), asc(bestFriends.friendId));
    return rows.map((r) => r.id);
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(bestFriends).where(eq(bestFriends.ownerId, accountId));
    await this.ctx.db.delete(bestFriends).where(eq(bestFriends.friendId, accountId));
  }
}

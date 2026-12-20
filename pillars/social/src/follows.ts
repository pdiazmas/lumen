import {
  LumenError,
  type FollowState,
  type PeoplePage,
  type PublicProfile,
  type SocialPerson,
} from '@lumen/contracts';
import { and, count, desc, eq, inArray, lt, or, type SQL } from 'drizzle-orm';
import type { SocialContext } from './context';
import { bestFriends, follows, profiles } from './schema';

const PAGE_SIZE = 50;
const MUTUAL_NAMES = 2;

type Direction = 'followers' | 'following';

/** Cursor opaco: fecha e id del último de la página anterior. */
const encodeCursor = (createdAt: Date, id: string) => `${createdAt.toISOString()}_${id}`;
function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = cursor.split('_');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) {
    throw new LumenError('VALIDATION_FAILED');
  }
  return { at, id: id! };
}

/** Seguir, solicitudes y listas de seguidores y seguidos (SOC-02). */
export class FollowService {
  constructor(private readonly ctx: SocialContext) {}

  /** La cuenta existe, está activa y no hay bloqueo entre las dos: si no, «no encontrado». */
  async visible(viewerId: string, accountId: string): Promise<PublicProfile> {
    const [profile] = await this.ctx.identity.profiles([accountId]);
    if (!profile || (await this.ctx.identity.isBlockedBetween(viewerId, accountId))) {
      throw new LumenError('NOT_FOUND');
    }
    return profile;
  }

  async state(followerId: string, followeeId: string): Promise<FollowState> {
    const [row] = await this.ctx.db
      .select({ status: follows.status })
      .from(follows)
      .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)));
    return row?.status ?? 'none';
  }

  /** Seguir a una cuenta pública es inmediato; a una privada queda como solicitud. */
  async follow(viewerId: string, accountId: string): Promise<FollowState> {
    if (viewerId === accountId) throw new LumenError('VALIDATION_FAILED');
    await this.visible(viewerId, accountId);
    const current = await this.state(viewerId, accountId);
    if (current !== 'none') return current;
    const [target] = await this.ctx.db
      .select({ private: profiles.private })
      .from(profiles)
      .where(eq(profiles.accountId, accountId));
    const status = target?.private ? 'requested' : 'following';
    await this.ctx.db
      .insert(follows)
      .values({
        followerId: viewerId,
        followeeId: accountId,
        status,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing();
    return this.state(viewerId, accountId);
  }

  /** Dejar de seguir o retirar la solicitud. */
  async unfollow(viewerId: string, accountId: string): Promise<void> {
    await this.ctx.db.delete(follows).where(this.edge(viewerId, accountId));
  }

  async removeFollower(me: string, followerId: string): Promise<void> {
    await this.ctx.db.delete(follows).where(this.edge(followerId, me));
  }

  async accept(me: string, requesterId: string): Promise<void> {
    const updated = await this.ctx.db
      .update(follows)
      .set({ status: 'following' })
      .where(and(this.edge(requesterId, me), eq(follows.status, 'requested')))
      .returning({ id: follows.followerId });
    if (!updated.length) throw new LumenError('NOT_FOUND');
  }

  async decline(me: string, requesterId: string): Promise<void> {
    await this.ctx.db
      .delete(follows)
      .where(and(this.edge(requesterId, me), eq(follows.status, 'requested')));
  }

  /** Al pasar a cuenta pública se aceptan las solicitudes pendientes. */
  async acceptAll(me: string): Promise<void> {
    await this.ctx.db
      .update(follows)
      .set({ status: 'following' })
      .where(and(eq(follows.followeeId, me), eq(follows.status, 'requested')));
  }

  requests(me: string, cursor?: string): Promise<PeoplePage> {
    return this.page(me, 'followers', me, 'requested', cursor);
  }

  /** Seguidores o seguidos: los ve su dueño y, si la cuenta es privada, solo quien la sigue. */
  async list(
    viewerId: string,
    accountId: string,
    direction: Direction,
    cursor?: string,
  ): Promise<PeoplePage> {
    await this.visible(viewerId, accountId);
    if (await this.locked(viewerId, accountId)) throw new LumenError('FORBIDDEN');
    return this.page(viewerId, direction, accountId, 'following', cursor);
  }

  /** Cuenta privada que quien mira no sigue. */
  async locked(viewerId: string, accountId: string): Promise<boolean> {
    if (viewerId === accountId) return false;
    const [row] = await this.ctx.db
      .select({ private: profiles.private })
      .from(profiles)
      .where(eq(profiles.accountId, accountId));
    return !!row?.private && (await this.state(viewerId, accountId)) !== 'following';
  }

  async counts(accountId: string): Promise<{ followers: number; following: number }> {
    const total = async (where: SQL | undefined) =>
      (await this.ctx.db.select({ n: count() }).from(follows).where(where))[0]?.n ?? 0;
    const accepted = eq(follows.status, 'following');
    return {
      followers: await total(and(eq(follows.followeeId, accountId), accepted)),
      following: await total(and(eq(follows.followerId, accountId), accepted)),
    };
  }

  /** Gente a la que sigue quien mira que también sigue a la cuenta. */
  async mutuals(viewerId: string, accountId: string): Promise<{ names: string[]; others: number }> {
    if (viewerId === accountId) return { names: [], others: 0 };
    const mine = this.ctx.db
      .select({ id: follows.followeeId })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.status, 'following')));
    const rows = await this.ctx.db
      .select({ id: follows.followerId })
      .from(follows)
      .where(
        and(
          eq(follows.followeeId, accountId),
          eq(follows.status, 'following'),
          inArray(follows.followerId, mine),
        ),
      )
      .orderBy(desc(follows.createdAt));
    const known = await this.ctx.identity.profiles(rows.map((r) => r.id));
    const names = known.slice(0, MUTUAL_NAMES).map((p) => p.displayName ?? `@${p.username}`);
    return { names, others: known.length - names.length };
  }

  /** Cuentas que sigue `accountId`, las más recientes primero. */
  async followingIds(accountId: string, limit: number): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: follows.followeeId })
      .from(follows)
      .where(and(eq(follows.followerId, accountId), eq(follows.status, 'following')))
      .orderBy(desc(follows.createdAt))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  /** Al bloquear se rompe toda relación entre las dos cuentas (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    await this.ctx.db.delete(follows).where(or(this.edge(a, b), this.edge(b, a)));
    await this.ctx.db
      .delete(bestFriends)
      .where(
        or(
          and(eq(bestFriends.ownerId, a), eq(bestFriends.friendId, b)),
          and(eq(bestFriends.ownerId, b), eq(bestFriends.friendId, a)),
        ),
      );
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db
      .delete(follows)
      .where(or(eq(follows.followerId, accountId), eq(follows.followeeId, accountId)));
  }

  private edge(followerId: string, followeeId: string) {
    return and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId));
  }

  private async page(
    viewerId: string,
    direction: Direction,
    accountId: string,
    status: 'requested' | 'following',
    cursor?: string,
  ): Promise<PeoplePage> {
    const own = direction === 'followers' ? follows.followeeId : follows.followerId;
    const other = direction === 'followers' ? follows.followerId : follows.followeeId;
    const after = decodeCursor(cursor);
    const rows = await this.ctx.db
      .select({ id: other, createdAt: follows.createdAt })
      .from(follows)
      .where(
        and(
          eq(own, accountId),
          eq(follows.status, status),
          after
            ? or(
                lt(follows.createdAt, after.at),
                and(eq(follows.createdAt, after.at), lt(other, after.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(follows.createdAt), desc(other))
      .limit(PAGE_SIZE + 1);
    const pageRows = rows.slice(0, PAGE_SIZE);
    const last = pageRows.at(-1);
    return {
      people: await this.people(
        viewerId,
        pageRows.map((r) => r.id),
      ),
      next: rows.length > PAGE_SIZE && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  /** Perfiles en el mismo orden, con la relación de quien mira con cada uno. */
  private async people(viewerId: string, ids: string[]): Promise<SocialPerson[]> {
    if (!ids.length) return [];
    const [found, mine] = await Promise.all([
      this.ctx.identity.profiles(ids),
      this.ctx.db
        .select({ id: follows.followeeId, status: follows.status })
        .from(follows)
        .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, ids))),
    ]);
    const byId = new Map(found.map((p) => [p.accountId, p]));
    const states = new Map(mine.map((r) => [r.id, r.status]));
    return ids.flatMap((id) => {
      const profile = byId.get(id);
      return profile ? [{ ...profile, following: states.get(id) ?? 'none' }] : [];
    });
  }
}

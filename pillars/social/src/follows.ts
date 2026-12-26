import {
  LumenError,
  normalizeWord,
  type FollowState,
  type PeoplePage,
  type PeopleQuery,
  type PublicProfile,
  type SocialPerson,
} from '@lumen/contracts';
import { and, desc, eq, gt, inArray, or, type SQL } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import { noneOf } from './queries';
import { newestFirst, PAGE_SIZE, pageOf } from './pagination';
import { bestFriends, follows, profiles } from './schema';

const MUTUAL_NAMES = 2;

/** Hasta cuántas personas se busca en una lista de seguidores. */
const SEARCHED_MAX = 5000;

type Direction = 'followers' | 'following';

/** De quién es la lista y quién sale en ella. */
const columns = (direction: Direction) =>
  direction === 'followers'
    ? { own: follows.followeeId, other: follows.followerId }
    : { own: follows.followerId, other: follows.followeeId };

/** Seguir, solicitudes y listas de seguidores y seguidos (SOC-02). */
export class FollowService {
  constructor(private readonly ctx: SocialContext) {}

  /** La cuenta existe, está activa y no hay bloqueo entre las dos: si no, «no encontrado». */
  async visible(viewerId: string, accountId: string): Promise<PublicProfile> {
    const [profile] = await this.ctx.identity.profiles([accountId], viewerId);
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
    // Si la han bloqueado entretanto, el bloqueo ya borró lo que había y esto habría llegado después.
    await this.visible(viewerId, accountId).catch(async (error: unknown) => {
      await this.unfollow(viewerId, accountId);
      throw error;
    });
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
    const updated = await this.approve(this.edge(requesterId, me));
    if (!updated.length) throw new LumenError('NOT_FOUND');
  }

  async decline(me: string, requesterId: string): Promise<void> {
    await this.ctx.db
      .delete(follows)
      .where(and(this.edge(requesterId, me), eq(follows.status, 'requested')));
  }

  /** Al pasar a cuenta pública se aceptan las solicitudes pendientes. */
  async acceptAll(me: string): Promise<void> {
    await this.approve(eq(follows.followeeId, me));
  }

  private approve(requests: SQL | undefined) {
    const now = this.ctx.clock.now();
    return this.ctx.db
      .update(follows)
      .set({ status: 'following', createdAt: now, acceptedAt: now })
      .where(and(requests, eq(follows.status, 'requested')))
      .returning({ id: follows.followerId });
  }

  /** Cuentas privadas que han aceptado la solicitud de la persona, lo último primero. */
  acceptedRequests(me: string, since: Date, max: number): Promise<{ actorId: string; at: Date }[]> {
    return this.ctx.db
      .select({ actorId: follows.followeeId, at: follows.createdAt })
      .from(follows)
      .where(and(eq(follows.followerId, me), gt(follows.acceptedAt, since)))
      .orderBy(desc(follows.acceptedAt))
      .limit(max);
  }

  /** Quién ha pedido seguir a la persona y cuándo, lo último primero, para el centro de avisos. */
  pendingRequests(me: string, max: number): Promise<{ actorId: string; at: Date }[]> {
    return this.ctx.db
      .select({ actorId: follows.followerId, at: follows.createdAt })
      .from(follows)
      .where(and(eq(follows.followeeId, me), eq(follows.status, 'requested')))
      .orderBy(desc(follows.createdAt))
      .limit(max);
  }

  requests(me: string, cursor?: string): Promise<PeoplePage> {
    return this.page(me, 'followers', me, 'requested', cursor);
  }

  /** Seguidores o seguidos: los ve su dueño y, si la cuenta es privada, solo quien la sigue. */
  async list(
    viewerId: string,
    accountId: string,
    direction: Direction,
    query: PeopleQuery = {},
  ): Promise<PeoplePage> {
    await this.visible(viewerId, accountId);
    if (await this.locked(viewerId, accountId)) throw new LumenError('FORBIDDEN');
    if (query.q) return this.find(viewerId, direction, accountId, query.q);
    return this.page(viewerId, direction, accountId, 'following', query.cursor);
  }

  /** Busca por nombre o @usuario entre los seguidores o seguidos más recientes. */
  private async find(
    viewerId: string,
    direction: Direction,
    accountId: string,
    text: string,
  ): Promise<PeoplePage> {
    const { own, other } = columns(direction);
    const rows = await this.ctx.db
      .select({ id: other })
      .from(follows)
      .where(
        and(
          eq(own, accountId),
          eq(follows.status, 'following'),
          noneOf(other, await this.ctx.identity.unseenIds(viewerId)),
        ),
      )
      .orderBy(desc(follows.createdAt))
      .limit(SEARCHED_MAX);
    const wanted = normalizeWord(text.replace(/^@/, ''));
    const found = (await this.ctx.identity.profiles(rows.map((r) => r.id))).filter(
      ({ username, displayName }) =>
        username.includes(wanted) || normalizeWord(displayName ?? '').includes(wanted),
    );
    const ids = found.slice(0, PAGE_SIZE).map((p) => p.accountId);
    return { people: await this.people(viewerId, ids), next: null };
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

  /** Seguidores y seguidos, contando solo a quien saldría en la lista de quien mira. */
  async counts(
    viewerId: string,
    accountId: string,
  ): Promise<{ followers: number; following: number }> {
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const total = (direction: Direction) => {
      const { own, other } = columns(direction);
      return this.ctx.db.$count(
        follows,
        and(eq(own, accountId), eq(follows.status, 'following'), noneOf(other, unseen)),
      );
    };
    const [followers, following] = await Promise.all([total('followers'), total('following')]);
    return { followers, following };
  }

  /** Gente a la que sigue quien mira que también sigue a la cuenta. */
  async mutuals(viewerId: string, accountId: string): Promise<{ names: string[]; others: number }> {
    if (viewerId === accountId) return { names: [], others: 0 };
    const mine = this.ctx.db
      .select({ id: follows.followeeId })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.status, 'following')));
    const shared = and(
      eq(follows.followeeId, accountId),
      eq(follows.status, 'following'),
      inArray(follows.followerId, mine),
      noneOf(follows.followerId, await this.ctx.identity.unseenIds(viewerId)),
    );
    const [total, rows] = await Promise.all([
      this.ctx.db.$count(follows, shared),
      this.ctx.db
        .select({ id: follows.followerId })
        .from(follows)
        .where(shared)
        .orderBy(desc(follows.createdAt))
        .limit(MUTUAL_NAMES),
    ]);
    const known = await this.ctx.identity.profiles(rows.map((r) => r.id));
    const names = known.map((p) => p.displayName ?? `@${p.username}`);
    return { names, others: names.length ? total - names.length : 0 };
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
    const { own, other } = columns(direction);
    const order = newestFirst(follows.createdAt, other, cursor);
    const rows = await this.ctx.db
      .select({ id: other, createdAt: follows.createdAt })
      .from(follows)
      .where(
        and(
          eq(own, accountId),
          eq(follows.status, status),
          noneOf(other, await this.ctx.identity.unseenIds(viewerId)),
          order.where,
        ),
      )
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => r);
    return {
      people: await this.people(
        viewerId,
        page.rows.map((r) => r.id),
      ),
      next: page.next,
    };
  }

  /** Perfiles en el mismo orden, con la relación de quien mira con cada uno. */
  async people(viewerId: string, ids: string[]): Promise<SocialPerson[]> {
    if (!ids.length) return [];
    const [found, closed, mine] = await Promise.all([
      socialCards(this.ctx, ids),
      this.ctx.db
        .select({ id: profiles.accountId })
        .from(profiles)
        .where(and(inArray(profiles.accountId, ids), eq(profiles.private, true))),
      this.ctx.db
        .select({ id: follows.followeeId, status: follows.status })
        .from(follows)
        .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, ids))),
    ]);
    const byId = new Map(found.map((p) => [p.accountId, p]));
    const states = new Map(mine.map((r) => [r.id, r.status]));
    const locked = new Set(closed.map((r) => r.id));
    return ids.flatMap((id) => {
      const profile = byId.get(id);
      if (!profile) return [];
      return [{ ...profile, following: states.get(id) ?? 'none', private: locked.has(id) }];
    });
  }
}

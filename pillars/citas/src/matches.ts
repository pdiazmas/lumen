import {
  LumenError,
  type Match,
  type Matches,
  type MatchIds,
  type ReceivedLike,
  type ReceivedLikes,
} from '@lumen/contracts';
import { and, desc, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { HiddenService } from './hidden';
import type { LikeService } from './likes';
import type { PlanService } from './plans';
import type { ProfileService, VisibleProfile } from './profiles';
import { answeredBy, lockProfiles, relationBetween } from './relations';
import { likes, profiles, removals } from './schema';

const theirs = alias(likes, 'theirs');

/**
 * Tope de matches y de likes recibidos que se montan de una vez: cada fila pide perfil y fotos, y
 * el centro de avisos lo repite a menudo. Salen los más recientes.
 */
const LIST_MAX = 100;
/** Likes por contestar que se cuentan y se ponen delante en Descubrir, los más recientes. */
const ADMIRERS_MAX = 500;

type LikeRow = typeof likes.$inferSelect;
/** Un like recibido sin contestar, con el perfil de quien lo dio. */
export interface Admirer {
  like: LikeRow;
  visible: VisibleProfile;
}

/**
 * Matches (CIT-10): el like es mutuo. Deshacer un match (CIT-38) borra los likes entre las dos
 * personas y las aparta de Descubrir para siempre; la conversación se borra en los dos móviles
 * porque el chat de Citas solo existe con un match.
 */
export class MatchService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly likes: LikeService,
    private readonly plans: PlanService,
    private readonly hidden: HiddenService,
  ) {}

  async list(viewerId: string): Promise<Matches> {
    await this.profiles.assertExists(viewerId);
    const [matches, admirers] = await Promise.all([this.recent(viewerId), this.admirers(viewerId)]);
    return { matches, likesReceived: admirers.length };
  }

  /** Los matches más recientes que se pueden enseñar. */
  async recent(viewerId: string): Promise<Match[]> {
    const rows = await this.mutual(viewerId)
      // Por fecha del match (el like más reciente de los dos), que es lo que el tope debe conservar.
      .orderBy(desc(sql`greatest(${likes.createdAt}, ${theirs.createdAt})`))
      .limit(LIST_MAX);
    return this.toMatches(viewerId, rows);
  }

  /** Un match concreto, aunque la lista sea más larga que su tope. */
  async one(viewerId: string, otherId: string): Promise<Match> {
    const [match] = await this.toMatches(viewerId, await this.mutual(viewerId, otherId));
    if (!match) throw new LumenError('NOT_FOUND');
    return match;
  }

  /**
   * Con quién hay match, sin tope y aunque su perfil no se pueda enseñar ahora mismo: es lo que
   * decide en el móvil si la conversación sigue o se borra (CIT-10, CIT-38).
   */
  async ids(viewerId: string): Promise<MatchIds> {
    const rows = await this.mutual(viewerId);
    return { accountIds: rows.map(({ mine }) => mine.targetId) };
  }

  /** Likes mutuos de una persona, o solo los que tiene con otra. */
  private mutual(viewerId: string, otherId?: string) {
    return this.ctx.db
      .select({ mine: likes, theirs })
      .from(likes)
      .innerJoin(
        theirs,
        and(eq(theirs.likerId, likes.targetId), eq(theirs.targetId, likes.likerId)),
      )
      .where(and(eq(likes.likerId, viewerId), otherId ? eq(likes.targetId, otherId) : undefined))
      .$dynamic();
  }

  private async toMatches(
    viewerId: string,
    rows: { mine: LikeRow; theirs: LikeRow }[],
  ): Promise<Match[]> {
    const visible = await this.profiles.visibleMany(
      viewerId,
      rows.map(({ mine }) => mine.targetId),
    );
    const shown = await this.profiles.presentMany([...visible.values()]);
    return rows.flatMap(({ mine, theirs: their }): Match[] => {
      const profile = shown.get(mine.targetId);
      if (!profile) return [];
      const matchedAt = mine.createdAt > their.createdAt ? mine.createdAt : their.createdAt;
      return [
        {
          profile,
          matchedAt: matchedAt.toISOString(),
          theirItem: their.item,
          theirComment: their.comment,
          myItem: mine.item,
          myComment: mine.comment,
        },
      ];
    });
  }

  /**
   * Quién te ha dado like y aún no has contestado, del más reciente al más antiguo. Sin quien está
   * en pausa, se oculta, tiene bloqueo o ha perdido la verificación: son los que se pueden contestar.
   */
  async admirers(viewerId: string): Promise<Admirer[]> {
    const { liked, passed } = answeredBy(this.ctx.db, viewerId);
    const apart = [...(await this.hidden.apart(viewerId))];
    const rows = await this.ctx.db
      .select({ like: likes })
      .from(likes)
      .innerJoin(profiles, eq(profiles.accountId, likes.likerId))
      .leftJoin(removals, eq(removals.accountId, likes.likerId))
      .where(
        and(
          eq(likes.targetId, viewerId),
          notInArray(likes.likerId, liked),
          notInArray(likes.likerId, passed),
          eq(profiles.paused, false),
          isNull(removals.accountId),
          apart.length ? notInArray(likes.likerId, apart) : undefined,
        ),
      )
      .orderBy(desc(likes.createdAt))
      .limit(ADMIRERS_MAX);
    const people = await this.profiles.visibleMany(
      viewerId,
      rows.map(({ like }) => like.likerId),
    );
    return rows.flatMap(({ like }): Admirer[] => {
      const visible = people.get(like.likerId);
      return visible ? [{ like, visible }] : [];
    });
  }

  /**
   * Likes recibidos sin contestar (CIT-09). Con Plus o Premium se ve quién y qué le gustó; si no,
   * solo cuántos y cuándo.
   */
  async received(viewerId: string): Promise<ReceivedLikes> {
    await this.profiles.assertExists(viewerId);
    const [{ seeLikes }, admirers] = await Promise.all([
      this.plans.perks(viewerId),
      this.admirers(viewerId),
    ]);
    const recent = admirers.slice(0, LIST_MAX);
    const shown = seeLikes
      ? await this.profiles.presentMany(recent.map(({ visible }) => visible))
      : null;
    const received = recent.map(({ like }): ReceivedLike => ({
      profile: shown?.get(like.likerId) ?? null,
      item: shown ? like.item : null,
      comment: shown ? like.comment : null,
      superlike: like.superlike,
      likedAt: like.createdAt.toISOString(),
    }));
    return { visible: seeLikes, likes: received };
  }

  /** Deshacer un match. Si la otra persona ya lo había deshecho, está hecho. */
  async unmatch(viewerId: string, otherId: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, viewerId, otherId);
      const { liked, likedBack, separated } = await relationBetween(tx, viewerId, otherId);
      if (separated) return;
      if (!liked || !likedBack) throw new LumenError('NOT_FOUND');
      await this.likes.separate(tx, viewerId, otherId);
    });
  }
}

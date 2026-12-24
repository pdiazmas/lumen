import {
  LumenError,
  type Match,
  type Matches,
  type ReceivedLike,
  type ReceivedLikes,
} from '@lumen/contracts';
import { and, desc, eq, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import { answeredBy, between, type LikeService } from './likes';
import type { PlanService } from './plans';
import type { ProfileService } from './profiles';
import { likes } from './schema';

const theirs = alias(likes, 'theirs');

/**
 * Matches (CIT-10): el like es mutuo. Deshacer un match (CIT-38) borra los likes entre las dos
 * personas y las aparta de Descubrir para siempre; la conversación se borra en los dos móviles
 * porque el chat de Citas solo existe con un match.
 */
/**
 * Tope de matches y de likes recibidos que se montan de una vez: cada fila pide perfil y fotos, y
 * el centro de avisos lo repite a menudo. Salen los más recientes.
 */
const LIST_MAX = 100;

export class MatchService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly likes: LikeService,
    private readonly plans: PlanService,
  ) {}

  async list(viewerId: string): Promise<Matches> {
    await this.profiles.assertExists(viewerId);
    const rows = await this.ctx.db
      .select({ mine: likes, theirs })
      .from(likes)
      .innerJoin(
        theirs,
        and(eq(theirs.likerId, likes.targetId), eq(theirs.targetId, likes.likerId)),
      )
      .where(eq(likes.likerId, viewerId))
      // Por fecha del match (el like más reciente de los dos), que es lo que el tope debe conservar.
      .orderBy(desc(sql`greatest(${likes.createdAt}, ${theirs.createdAt})`))
      .limit(LIST_MAX);
    const shown = await this.shown(
      viewerId,
      rows.map(({ mine }) => mine.targetId),
    );
    const matches: Match[] = [];
    for (const { mine, theirs: their } of rows) {
      const profile = shown.get(mine.targetId);
      if (!profile) continue;
      const matchedAt = mine.createdAt > their.createdAt ? mine.createdAt : their.createdAt;
      matches.push({
        profile,
        matchedAt: matchedAt.toISOString(),
        theirItem: their.item,
        theirComment: their.comment,
      });
    }
    matches.sort((a, b) => b.matchedAt.localeCompare(a.matchedAt));
    return { matches, likesReceived: (await this.admirers(viewerId)).size };
  }

  /** Los perfiles visibles de una lista de personas, ya presentados, en cuatro consultas en total. */
  private async shown(viewerId: string, accountIds: string[]) {
    const visible = await this.profiles.visibleMany(viewerId, accountIds);
    return this.profiles.presentMany([...visible.values()]);
  }

  /** Quién te ha dado like y aún no has contestado: saldrá antes en Descubrir. */
  async admirers(viewerId: string): Promise<Set<string>> {
    const rows = await this.ctx.db
      .select({ id: likes.likerId })
      .from(likes)
      .where(and(eq(likes.targetId, viewerId), ...this.unanswered(viewerId)));
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Likes recibidos sin contestar (CIT-09). Con Plus o Premium se ve quién y qué le gustó; si no,
   * solo cuántos y cuándo, y esas personas salen antes en Descubrir.
   */
  async received(viewerId: string): Promise<ReceivedLikes> {
    await this.profiles.assertExists(viewerId);
    const { seeLikes } = await this.plans.perks(viewerId);
    const rows = await this.ctx.db
      .select()
      .from(likes)
      .where(and(eq(likes.targetId, viewerId), ...this.unanswered(viewerId)))
      .orderBy(desc(likes.createdAt))
      .limit(LIST_MAX);
    const shown = await this.shown(
      viewerId,
      rows.map((row) => row.likerId),
    );
    const received: ReceivedLike[] = [];
    for (const row of rows) {
      const profile = shown.get(row.likerId);
      if (!profile) continue;
      received.push({
        profile: seeLikes ? profile : null,
        item: seeLikes ? row.item : null,
        comment: seeLikes ? row.comment : null,
        superlike: row.superlike,
        likedAt: row.createdAt.toISOString(),
      });
    }
    return { visible: seeLikes, likes: received };
  }

  async unmatch(viewerId: string, otherId: string): Promise<void> {
    const found = await this.ctx.db
      .select({ id: likes.likerId })
      .from(likes)
      .where(between(viewerId, otherId));
    if (found.length < 2) throw new LumenError('NOT_FOUND');
    await this.likes.separate(viewerId, otherId);
  }

  /** Likes recibidos que aún no has devuelto ni pasado. */
  private unanswered(viewerId: string) {
    const { liked, passed } = answeredBy(this.ctx.db, viewerId);
    return [notInArray(likes.likerId, liked), notInArray(likes.likerId, passed)];
  }
}

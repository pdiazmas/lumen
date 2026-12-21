import { LumenError, type Match, type Matches } from '@lumen/contracts';
import { and, desc, eq, notInArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CitasContext } from './context';
import type { ProfileService } from './profiles';
import { answeredBy } from './likes';
import { likes, passes } from './schema';

const theirs = alias(likes, 'theirs');

/**
 * Matches (CIT-10): el like es mutuo. Deshacer un match (CIT-38) borra los likes entre las dos
 * personas y las aparta de Descubrir para siempre; la conversación se borra en los dos móviles
 * porque el chat de Citas solo existe con un match.
 */
export class MatchService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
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
      .orderBy(desc(likes.createdAt));
    const matches: Match[] = [];
    for (const { mine, theirs: their } of rows) {
      const visible = await this.profiles.visibleTo(viewerId, mine.targetId);
      if (!visible) continue;
      const matchedAt = mine.createdAt > their.createdAt ? mine.createdAt : their.createdAt;
      matches.push({
        profile: await this.profiles.present(visible.account, visible.row, false),
        matchedAt: matchedAt.toISOString(),
        theirItem: their.item,
        theirComment: their.comment,
      });
    }
    matches.sort((a, b) => b.matchedAt.localeCompare(a.matchedAt));
    return { matches, likesReceived: (await this.admirers(viewerId)).size };
  }

  /** Quién te ha dado like y aún no has contestado: saldrá antes en Descubrir. */
  async admirers(viewerId: string): Promise<Set<string>> {
    const rows = await this.ctx.db
      .select({ id: likes.likerId })
      .from(likes)
      .where(and(eq(likes.targetId, viewerId), ...this.unanswered(viewerId)));
    return new Set(rows.map((r) => r.id));
  }

  async unmatch(viewerId: string, otherId: string): Promise<void> {
    const pair = (a: string, b: string) => and(eq(likes.likerId, a), eq(likes.targetId, b));
    const found = await this.ctx.db
      .select({ id: likes.likerId })
      .from(likes)
      .where(or(pair(viewerId, otherId), pair(otherId, viewerId)));
    if (found.length < 2) throw new LumenError('NOT_FOUND');
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.delete(likes).where(or(pair(viewerId, otherId), pair(otherId, viewerId)));
      await tx
        .insert(passes)
        .values([
          { passerId: viewerId, targetId: otherId, createdAt },
          { passerId: otherId, targetId: viewerId, createdAt },
        ])
        .onConflictDoNothing();
    });
  }

  /** Likes recibidos que aún no has devuelto ni pasado. */
  private unanswered(viewerId: string) {
    const { liked, passed } = answeredBy(this.ctx.db, viewerId);
    return [notInArray(likes.likerId, liked), notInArray(likes.likerId, passed)];
  }
}

import {
  LumenError,
  SUPERLIKES_PER_WEEK,
  type LikedItem,
  type LikeRequest,
  type LikeResult,
} from '@lumen/contracts';
import { and, count, eq, gte, or, type SQLWrapper } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import type { ProfileRow, ProfileService } from './profiles';
import { likes, passes } from './schema';

const WEEK_MS = 7 * 24 * 3600_000;

/** La foto o la respuesta que gusta tiene que estar en el perfil. */
const inProfile = (row: ProfileRow, item: LikedItem) =>
  item.kind === 'foto'
    ? row.photoIds.includes(item.mediaId) || row.answers.some((a) => a.mediaId === item.mediaId)
    : row.answers.some((a) => a.prompt === item.prompt);

/** Los likes entre dos personas, en los dos sentidos. */
export const between = (a: string, b: string) =>
  or(
    and(eq(likes.likerId, a), eq(likes.targetId, b)),
    and(eq(likes.likerId, b), eq(likes.targetId, a)),
  );

/** Subconsultas con los perfiles a los que `accountId` ya dio like o pasó. */
export const answeredBy = (
  db: CitasDb,
  accountId: string,
): { liked: SQLWrapper; passed: SQLWrapper } => ({
  liked: db.select({ id: likes.targetId }).from(likes).where(eq(likes.likerId, accountId)),
  passed: db.select({ id: passes.targetId }).from(passes).where(eq(passes.passerId, accountId)),
});

/** Likes con comentario (CIT-06), likes destacados (CIT-07) y pasar (CIT-05). */
export class LikeService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
  ) {}

  async like(likerId: string, request: LikeRequest): Promise<LikeResult> {
    const { targetId, item, comment, superlike } = request;
    const visible = await this.target(likerId, targetId);
    if (item && !inProfile(visible.row, item)) throw new LumenError('VALIDATION_FAILED');
    if (superlike && (await this.superlikesLeft(likerId)) < 1) {
      throw new LumenError('RATE_LIMITED');
    }
    await this.ctx.db
      .insert(likes)
      .values({ likerId, targetId, item, comment, superlike, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
    return {
      match: await this.liked(targetId, likerId),
      superlikesLeft: await this.superlikesLeft(likerId),
    };
  }

  async pass(passerId: string, targetId: string): Promise<void> {
    await this.target(passerId, targetId);
    await this.ctx.db
      .insert(passes)
      .values({ passerId, targetId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  /** Likes destacados que quedan esta semana: uno gratis cada 7 días. */
  async superlikesLeft(accountId: string): Promise<number> {
    const since = new Date(this.ctx.clock.now().getTime() - WEEK_MS);
    const [row] = await this.ctx.db
      .select({ used: count() })
      .from(likes)
      .where(
        and(eq(likes.likerId, accountId), eq(likes.superlike, true), gte(likes.createdAt, since)),
      );
    return Math.max(0, SUPERLIKES_PER_WEEK - (row?.used ?? 0));
  }

  async liked(likerId: string, targetId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ id: likes.likerId })
      .from(likes)
      .where(and(eq(likes.likerId, likerId), eq(likes.targetId, targetId)));
    return !!row;
  }

  /**
   * Separa a dos personas para siempre en Citas: sin likes entre ellas y sin volver a verse en
   * Descubrir (deshacer un match, denunciar).
   */
  async separate(a: string, b: string): Promise<void> {
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.delete(likes).where(between(a, b));
      await tx
        .insert(passes)
        .values([
          { passerId: a, targetId: b, createdAt },
          { passerId: b, targetId: a, createdAt },
        ])
        .onConflictDoNothing();
    });
  }

  /** Al bloquear se borran los likes entre las dos personas (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    await this.ctx.db.delete(likes).where(between(a, b));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db
      .delete(likes)
      .where(or(eq(likes.likerId, accountId), eq(likes.targetId, accountId)));
    await this.ctx.db
      .delete(passes)
      .where(or(eq(passes.passerId, accountId), eq(passes.targetId, accountId)));
  }

  /** Solo se actúa sobre perfiles que se pueden ver, y nunca sobre el propio. */
  private async target(viewerId: string, targetId: string) {
    if (viewerId === targetId) throw new LumenError('VALIDATION_FAILED');
    const visible = await this.profiles.visibleTo(viewerId, targetId);
    if (!visible) throw new LumenError('NOT_FOUND');
    return visible;
  }
}

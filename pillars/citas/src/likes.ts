import { LumenError, type LikedItem, type LikeRequest, type LikeResult } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, gte, lt, or } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import type { PlanService } from './plans';
import type { ProfileRow, ProfileService } from './profiles';
import {
  between,
  endedBetween,
  endLikes,
  involving,
  lockProfiles,
  relationBetween,
} from './relations';
import { endedMatches, likes, passes, superlikeUses } from './schema';

const WEEK_MS = 7 * 24 * 3600_000;
const ENDED_MS = 30 * 24 * 3600_000;

/** La foto o la respuesta que gusta tiene que estar en el perfil. */
const inProfile = (row: ProfileRow, item: LikedItem) =>
  item.kind === 'foto'
    ? row.photoIds.includes(item.mediaId) || row.answers.some((a) => a.mediaId === item.mediaId)
    : row.answers.some((a) => a.prompt === item.prompt);

/** Likes con comentario (CIT-06), likes destacados (CIT-07) y pasar (CIT-05). */
export class LikeService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly plans: PlanService,
  ) {}

  /**
   * Da like a un perfil que se puede abrir. Repetirlo no hace nada (el móvil reintenta), salvo pasar
   * de normal a destacado, y dar like a alguien descartado anula el descarte.
   */
  async like(likerId: string, request: LikeRequest): Promise<LikeResult> {
    const { item, comment, superlike } = request;
    const targetId = await this.profiles.knownAccount(likerId, request.targetId);
    if (likerId === targetId) throw new LumenError('VALIDATION_FAILED');
    const visible = await this.profiles.reachable(likerId, targetId);
    if (!visible || visible.row.paused) throw new LumenError('NOT_FOUND');
    if (item && !inProfile(visible.row, item)) throw new LumenError('VALIDATION_FAILED');
    const { superlikesPerWeek } = await this.plans.perks(likerId);
    return this.ctx.db.transaction(async (tx) => {
      const existing = await lockProfiles(tx, likerId, targetId);
      const { likedBack, separated } = await relationBetween(tx, likerId, targetId);
      if (
        existing.size < 2 ||
        separated ||
        // Otra vez, ya con los perfiles bloqueados: un bloqueo pudo llegar mientras tanto.
        (await this.ctx.identity.isBlockedBetween(likerId, targetId))
      )
        throw new LumenError('NOT_FOUND');
      const mine = and(eq(likes.likerId, likerId), eq(likes.targetId, targetId));
      const [given] = await tx.select().from(likes).where(mine);
      const now = this.ctx.clock.now();
      if (superlike && !given?.superlike) {
        const wait = await this.superlikeWait(tx, likerId, superlikesPerWeek);
        if (wait) throw new LumenError('RATE_LIMITED', undefined, undefined, wait);
        await tx.insert(superlikeUses).values({ id: uuidv7(), accountId: likerId, usedAt: now });
      }
      const [taken] = await tx
        .delete(passes)
        .where(and(eq(passes.passerId, likerId), eq(passes.targetId, targetId)))
        .returning();
      // Volver a dar un like retirado no es una novedad, salvo que sea justo lo que hace el match.
      const createdAt = likedBack ? now : (taken?.likedAt ?? now);
      if (!given)
        await tx.insert(likes).values({ likerId, targetId, item, comment, superlike, createdAt });
      else if (superlike && !given.superlike)
        await tx.update(likes).set({ item, comment, superlike }).where(mine);
      if (likedBack) await tx.delete(endedMatches).where(endedBetween(likerId, targetId));
      const used = await this.usedSuperlikes(tx, likerId);
      return { match: likedBack, superlikesLeft: Math.max(0, superlikesPerWeek - used) };
    });
  }

  /**
   * Descarta un perfil. Vale siempre, también si mientras tanto se ha pausado u ocultado: la
   * respuesta no dice nada de la otra persona. Retira un like propio sin contestar (el móvil pudo
   * perder la respuesta), pero nunca deshace un match.
   */
  async pass(passerId: string, id: string): Promise<void> {
    await this.profiles.assertExists(passerId);
    const targetId = await this.profiles.accountOf(passerId, id);
    if (!targetId) return;
    if (passerId === targetId) throw new LumenError('VALIDATION_FAILED');
    await this.ctx.db.transaction(async (tx) => {
      const existing = await lockProfiles(tx, passerId, targetId);
      if (existing.size < 2) return;
      const { liked, likedBack } = await relationBetween(tx, passerId, targetId);
      if (liked && likedBack) return;
      const [taken] = await tx
        .delete(likes)
        .where(and(eq(likes.likerId, passerId), eq(likes.targetId, targetId)))
        .returning();
      await tx
        .insert(passes)
        .values({ passerId, targetId, createdAt: this.ctx.clock.now(), likedAt: taken?.createdAt })
        .onConflictDoNothing();
    });
  }

  /** Likes destacados que quedan en los últimos 7 días, según el plan (CIT-07, CIT-30). */
  async superlikesLeft(accountId: string): Promise<number> {
    const { superlikesPerWeek } = await this.plans.perks(accountId);
    return Math.max(0, superlikesPerWeek - (await this.usedSuperlikes(this.ctx.db, accountId)));
  }

  /**
   * Separa a dos personas para siempre en Citas: sin likes entre ellas y sin volver a verse en
   * Descubrir (deshacer un match, denunciar).
   */
  async separate(tx: CitasDb, a: string, b: string): Promise<void> {
    const createdAt = this.ctx.clock.now();
    await endLikes(tx, between(a, b), createdAt);
    await tx
      .insert(passes)
      .values([
        { passerId: a, targetId: b, separated: true, createdAt },
        { passerId: b, targetId: a, separated: true, createdAt },
      ])
      .onConflictDoUpdate({
        target: [passes.passerId, passes.targetId],
        set: { separated: true },
      });
  }

  /** Al bloquear se borran los likes entre las dos personas (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, a, b);
      await endLikes(tx, between(a, b), this.ctx.clock.now());
    });
  }

  /** Los likes destacados de hace más de una semana y los matches terminados hace 30 días. */
  async purgeExpired(): Promise<void> {
    const ended = new Date(this.ctx.clock.now().getTime() - ENDED_MS);
    await this.ctx.db.delete(endedMatches).where(lt(endedMatches.endedAt, ended));
    await this.ctx.db.delete(superlikeUses).where(lt(superlikeUses.usedAt, this.weekAgo()));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(likes).where(involving(accountId));
    await this.ctx.db
      .delete(passes)
      .where(or(eq(passes.passerId, accountId), eq(passes.targetId, accountId)));
    await this.ctx.db
      .delete(endedMatches)
      .where(or(eq(endedMatches.accountId, accountId), eq(endedMatches.otherId, accountId)));
    await this.ctx.db.delete(superlikeUses).where(eq(superlikeUses.accountId, accountId));
  }

  private weekAgo() {
    return new Date(this.ctx.clock.now().getTime() - WEEK_MS);
  }

  /** Segundos hasta poder dar otro destacado, o 0 si aún queda alguno. */
  private async superlikeWait(db: CitasDb, accountId: string, perWeek: number): Promise<number> {
    const [blocking] = await db
      .select({ usedAt: superlikeUses.usedAt })
      .from(superlikeUses)
      .where(and(eq(superlikeUses.accountId, accountId), gte(superlikeUses.usedAt, this.weekAgo())))
      .orderBy(desc(superlikeUses.usedAt))
      .offset(perWeek - 1)
      .limit(1);
    if (!blocking) return 0;
    const until = blocking.usedAt.getTime() + WEEK_MS;
    return Math.max(1, Math.ceil((until - this.ctx.clock.now().getTime()) / 1000));
  }

  private async usedSuperlikes(db: CitasDb, accountId: string): Promise<number> {
    const [row] = await db
      .select({ used: count() })
      .from(superlikeUses)
      .where(
        and(eq(superlikeUses.accountId, accountId), gte(superlikeUses.usedAt, this.weekAgo())),
      );
    return row?.used ?? 0;
  }
}

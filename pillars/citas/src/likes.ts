import { LumenError, type LikedItem, type LikeRequest, type LikeResult } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, gte, lt, or, sql } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import type { PlanService } from './plans';
import type { ProfileRow, ProfileService } from './profiles';
import {
  between,
  endedBetween,
  endedLimit,
  endLikes,
  part,
  involving,
  lockProfiles,
  relationBetween,
} from './relations';
import { endedMatches, likes, likeUses, passes, superlikeUses } from './schema';

const DAY_MS = 24 * 3600_000;
/** Lo que un perfil descartado tarda en volver a salir: unos seis meses (CIT-05). */
export const PASS_DAYS = 183;
/** Likes a gente nueva en 24 horas: de sobra para una persona y pocos para mandar publicidad. */
export const LIKES_PER_DAY = 100;

/** Dónde se apunta lo gastado de un tope y cuánto tarda en volver. */
interface Limit {
  table: typeof likeUses;
  windowMs: number;
}
const LIKES: Limit = { table: likeUses, windowMs: DAY_MS };
const SUPERLIKES: Limit = { table: superlikeUses, windowMs: 7 * DAY_MS };
const LIMITS = [LIKES, SUPERLIKES];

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
      // Primero el destacado: con los dos topes gastados, la espera no dice si le había dado like.
      if (superlike && !given?.superlike)
        await this.spend(tx, likerId, SUPERLIKES, superlikesPerWeek);
      // Contestar a quien ya te ha dado like no tiene tope.
      if (!given && !likedBack) await this.spend(tx, likerId, LIKES, LIKES_PER_DAY);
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
      const passedAt = this.ctx.clock.now();
      await tx
        .insert(passes)
        .values({ passerId, targetId, createdAt: passedAt, passedAt, likedAt: taken?.createdAt })
        // Si ya están separadas también consta: que faltara diría quién le ha denunciado.
        .onConflictDoUpdate({
          target: [passes.passerId, passes.targetId],
          set: { passedAt: sql`coalesce(${passes.passedAt}, excluded.passed_at)` },
        });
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
    await part(tx, a, [b], createdAt);
  }

  /** Al bloquear se borran los likes entre las dos personas (NUC-19). */
  async removeBetween(a: string, b: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, a, b);
      await endLikes(tx, between(a, b), this.ctx.clock.now());
    });
  }

  /**
   * Lo gastado de los topes que ya no cuenta, los matches terminados hace 30 días y los descartes de
   * hace seis meses, que así vuelven a salir. Las separaciones no caducan.
   */
  async purgeExpired(): Promise<void> {
    await this.ctx.db
      .delete(passes)
      .where(
        and(eq(passes.separated, false), lt(passes.createdAt, this.since(PASS_DAYS * DAY_MS))),
      );
    await this.ctx.db
      .delete(endedMatches)
      .where(lt(endedMatches.endedAt, endedLimit(this.ctx.clock.now())));
    for (const { table, windowMs } of LIMITS)
      await this.ctx.db.delete(table).where(lt(table.usedAt, this.since(windowMs)));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(likes).where(involving(accountId));
    await this.ctx.db
      .delete(passes)
      .where(or(eq(passes.passerId, accountId), eq(passes.targetId, accountId)));
    await this.ctx.db
      .delete(endedMatches)
      .where(or(eq(endedMatches.accountId, accountId), eq(endedMatches.otherId, accountId)));
    for (const { table } of LIMITS)
      await this.ctx.db.delete(table).where(eq(table.accountId, accountId));
  }

  private since(windowMs: number) {
    return new Date(this.ctx.clock.now().getTime() - windowMs);
  }

  private spent(accountId: string, { table, windowMs }: Limit) {
    return and(eq(table.accountId, accountId), gte(table.usedAt, this.since(windowMs)));
  }

  /** Gasta uno, o falla y dice cuántos segundos faltan para que quede otro libre. */
  private async spend(tx: CitasDb, accountId: string, limit: Limit, max: number): Promise<void> {
    const { table, windowMs } = limit;
    const usedAt = this.ctx.clock.now();
    const [blocking] = await tx
      .select({ usedAt: table.usedAt })
      .from(table)
      .where(this.spent(accountId, limit))
      .orderBy(desc(table.usedAt))
      .offset(max - 1)
      .limit(1);
    if (blocking) {
      const left = blocking.usedAt.getTime() + windowMs - usedAt.getTime();
      const seconds = Math.max(1, Math.ceil(left / 1000));
      throw new LumenError('RATE_LIMITED', undefined, undefined, seconds);
    }
    await tx.insert(table).values({ id: uuidv7(), accountId, usedAt });
  }

  private async usedSuperlikes(db: CitasDb, accountId: string): Promise<number> {
    const [row] = await db
      .select({ used: count() })
      .from(superlikeUses)
      .where(this.spent(accountId, SUPERLIKES));
    return row?.used ?? 0;
  }
}

import {
  LumenError,
  type EndedMatches,
  type Match,
  type Matches,
  type MatchIds,
  type ReceivedLike,
  type ReceivedLikes,
} from '@lumen/contracts';
import { and, desc, eq, isNull, lte, notInArray, sql, type SQL } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { HiddenService } from './hidden';
import type { LikeService } from './likes';
import type { PlanService } from './plans';
import type { ProfileService, VisibleProfile } from './profiles';
import {
  answeredBy,
  isMutual,
  lockProfiles,
  recentlyEnded,
  relationBetween,
  theirs,
} from './relations';
import { endedMatches, likes, profiles, removals } from './schema';

/**
 * Tope de matches y de likes recibidos que se montan de una vez: cada fila pide perfil y fotos, y
 * el centro de avisos lo repite a menudo. Salen los más recientes.
 */
const LIST_MAX = 100;
/** Likes por contestar que se cuentan y se ponen delante en Descubrir. */
const ADMIRERS_MAX = 500;

type LikeRow = typeof likes.$inferSelect;
/** El match se hace con el segundo like. */
const matchedAt = (a: LikeRow, b: LikeRow) =>
  a.createdAt > b.createdAt ? a.createdAt : b.createdAt;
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
    private readonly evidence: EvidenceService,
  ) {}

  async list(viewerId: string): Promise<Matches> {
    await this.profiles.assertExists(viewerId);
    const [matches, admirers] = await Promise.all([this.recent(viewerId), this.admirers(viewerId)]);
    return { matches, likesReceived: admirers.length };
  }

  /** Los matches más recientes que se pueden enseñar. */
  recent(viewerId: string): Promise<Match[]> {
    return this.latest(viewerId, this.mutual(viewerId));
  }

  /** De esos, los que cerró la otra persona: quien da el segundo like ya ve el match al darlo. */
  announced(viewerId: string): Promise<Match[]> {
    return this.latest(viewerId, this.mutual(viewerId, lte(likes.createdAt, theirs.createdAt)));
  }

  private async latest(
    viewerId: string,
    matches: ReturnType<MatchService['mutual']>,
  ): Promise<Match[]> {
    const rows = await matches
      // Por fecha del match (el like más reciente de los dos), que es lo que el tope debe conservar.
      .orderBy(desc(sql`greatest(${likes.createdAt}, ${theirs.createdAt})`))
      .limit(LIST_MAX);
    return this.toMatches(viewerId, rows);
  }

  /** Un match concreto, aunque la lista sea más larga que su tope. */
  async one(viewerId: string, id: string): Promise<Match> {
    const otherId = await this.profiles.knownAccount(viewerId, id);
    const [match] = await this.toMatches(
      viewerId,
      await this.mutual(viewerId, eq(likes.targetId, otherId)),
    );
    if (!match) throw new LumenError('NOT_FOUND');
    return match;
  }

  /**
   * Con quién hay match, sin tope y aunque su perfil no se pueda enseñar ahora mismo: es lo que
   * decide en el móvil si la conversación sigue o se borra (CIT-10, CIT-38). En `suspended`, con
   * quién se conserva pero no admite mensajes, porque uno de los dos perfiles no se puede enseñar.
   */
  async ids(viewerId: string): Promise<MatchIds> {
    const rows = await this.mutual(viewerId);
    const suspended = await this.suspended(viewerId, rows);
    return {
      accountIds: rows.map(({ mine }) => mine.targetId),
      suspended: suspended.map(({ id }) => id),
    };
  }

  /** Los matches que siguen pero ahora no se pueden enseñar, con la fecha del match. */
  private async suspended(viewerId: string, rows: { mine: LikeRow; theirs: LikeRow }[]) {
    const ids = rows.map(({ mine }) => mine.targetId);
    const visible = await this.profiles.visibleMany(viewerId, ids);
    return rows
      .filter(({ mine }) => !visible.has(mine.targetId))
      .map(({ mine, theirs: their }) => ({
        id: mine.targetId,
        at: matchedAt(mine, their),
        paused: true,
      }));
  }

  /**
   * A quién se puede denunciar aunque ya no se vea: con quien hubo match hace menos de 30 días y con
   * quien lo hay pero ha congelado su cuenta, la han sancionado o ha perdido la verificación.
   */
  async ended(viewerId: string): Promise<EndedMatches> {
    const rows = await this.ctx.db
      .select()
      .from(endedMatches)
      .where(recentlyEnded(viewerId, this.ctx.clock.now()))
      .orderBy(desc(endedMatches.endedAt))
      .limit(LIST_MAX);
    const ended = rows.map(({ otherId, endedAt }) => ({ id: otherId, at: endedAt, paused: false }));
    const matches = await this.mutual(viewerId);
    const people = [...(await this.suspended(viewerId, matches)), ...ended];
    const [accounts, reported] = await Promise.all([
      this.ctx.identity.anyProfiles(people.map(({ id }) => id)),
      this.evidence.reportedBy(viewerId),
    ]);
    const known = new Map(accounts.map((account) => [account.accountId, account]));
    return {
      people: people.flatMap(({ id, at, paused }) => {
        const account = known.get(id);
        const endedAt = at.toISOString();
        return account ? [{ ...account, endedAt, reported: reported.has(id), paused }] : [];
      }),
    };
  }

  /** Likes mutuos de una persona, o solo los que cumplen algo más. */
  private mutual(viewerId: string, which?: SQL) {
    return this.ctx.db
      .select({ mine: likes, theirs })
      .from(likes)
      .innerJoin(theirs, isMutual)
      .where(and(eq(likes.likerId, viewerId), which))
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
    const shown = await this.profiles.presentMany([...visible.values()], 'match');
    return rows.flatMap(({ mine, theirs: their }): Match[] => {
      const profile = shown.get(mine.targetId);
      if (!profile) return [];
      return [
        {
          profile,
          matchedAt: matchedAt(mine, their).toISOString(),
          theirItem: their.item,
          theirComment: their.comment,
          myItem: mine.item,
          myComment: mine.comment,
        },
      ];
    });
  }

  /**
   * Quién te ha dado like y aún no has contestado: los destacados y luego el resto, del más reciente al
   * más antiguo, para que el tope no deje fuera un destacado, que se gasta. Sin quien está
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
      .orderBy(desc(likes.superlike), desc(likes.createdAt))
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

  /** Los que caben en la lista, por fecha, aunque el tope guarde antes los destacados. */
  private async waiting(viewerId: string): Promise<Admirer[]> {
    return (await this.admirers(viewerId))
      .slice(0, LIST_MAX)
      .sort((a, b) => b.like.createdAt.getTime() - a.like.createdAt.getTime());
  }

  /**
   * Likes recibidos sin contestar (CIT-09). Con Plus o Premium se ve quién y qué le gustó; si no,
   * solo cuántos y cuándo.
   */
  async received(viewerId: string): Promise<ReceivedLikes> {
    await this.profiles.assertExists(viewerId);
    const [{ seeLikes }, recent] = await Promise.all([
      this.plans.perks(viewerId),
      this.waiting(viewerId),
    ]);
    const shown = seeLikes
      ? await this.profiles.presentMany(
          recent.map(({ visible }) => visible),
          'desconocido',
        )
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

  /**
   * Deshacer un match. Si ya se había acabado (al bloquear, por ejemplo) también separa para siempre;
   * si nunca lo hubo, está hecho: decir otra cosa contaría algo de la otra persona.
   */
  async unmatch(viewerId: string, id: string): Promise<void> {
    const otherId = await this.profiles.reportable(viewerId, id);
    if (!otherId) return;
    await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, viewerId, otherId);
      const { liked, likedBack } = await relationBetween(tx, viewerId, otherId);
      const [ended] = await tx
        .select({ id: endedMatches.otherId })
        .from(endedMatches)
        .where(
          and(recentlyEnded(viewerId, this.ctx.clock.now()), eq(endedMatches.otherId, otherId)),
        );
      if ((liked && likedBack) || ended) await this.likes.separate(tx, viewerId, otherId);
    });
  }
}

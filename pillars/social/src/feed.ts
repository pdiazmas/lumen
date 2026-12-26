import {
  FEED_PAGE_MAX,
  INTERESTS,
  type FeedMode,
  type HashtagInfo,
  type Interest,
  type Post,
  type PostPage,
  type ReelsScope,
  type LumenTagRef,
} from '@lumen/contracts';
import { and, count, desc, eq, gt, inArray, notInArray, sql, type SQL } from 'drizzle-orm';
import type { BestFriendsService } from './best-friends';
import type { SocialContext } from './context';
import { countComments, countPerPost } from './counts';
import type { FollowService } from './follows';
import { decodeRanked, newestFirst, PAGE_SIZE, pageOf } from './pagination';
import type { PostService } from './posts';
import { readableComments } from './queries';
import { RankedLists } from './ranked-lists';
import {
  jitter,
  NO_TASTE,
  scoreOf,
  spread,
  type RecommendationService,
  type Taste,
} from './recommendations';
import type { SafetyService } from './safety';
import { hashtagFollows, postTags, posts } from './schema';
import type { PostRow, Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** «Para ti» y «Destacadas» ordenan lo de los últimos días, no todo el historial. */
const RANKED_WINDOW_MS = 30 * DAY_MS;
const RANKED_CANDIDATES = 500;
/** Sitio reservado a lo de quien sigues, para que mucha actividad ajena no lo deje fuera. */
const FOLLOWED_CANDIDATES = 200;
const FOLLOWED_MAX = 5000;

const NOBODY: ReadonlySet<string> = new Set();

interface Preferences {
  taste?: Taste;
  followed?: ReadonlySet<string>;
  followedTags?: ReadonlySet<string>;
}

interface Ranked {
  row: PostRow;
  authorId: string;
  score: number;
}

/**
 * Feed con «Para ti», «Siguiendo» y «Amigos» (SOC-11), Explorar (SOC-12), Reels y páginas de
 * etiquetas (SOC-30) y lugares.
 */
export class FeedService {
  private readonly lists = new RankedLists();

  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly follows: FollowService,
    private readonly bestFriends: BestFriendsService,
    private readonly posts: PostService,
    private readonly safety: SafetyService,
    private readonly recommendations: RecommendationService,
  ) {}

  async feed(
    viewerId: string,
    mode: FeedMode,
    cursor?: string,
    limit = FEED_PAGE_MAX,
  ): Promise<PostPage> {
    if (mode === 'para-ti') {
      return this.forYou(viewerId, cursor, await this.safety.recommendable(viewerId), limit);
    }
    const unmuted = await this.safety.unmuted(viewerId);
    const authors =
      mode === 'siguiendo'
        ? [viewerId, ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX))]
        : await this.bestFriends.ids(viewerId);
    const scope = and(inArray(posts.authorId, authors), unmuted)!;
    return this.chronological(viewerId, scope, cursor, limit);
  }

  /**
   * Reels (m-soc-reels, SOC-05): como «Para ti», pero solo con publicaciones de un vídeo; con
   * `siguiendo`, los de las cuentas que se siguen, del más reciente al más antiguo.
   */
  async reels(viewerId: string, cursor?: string, scope: ReelsScope = 'para-ti'): Promise<PostPage> {
    const reels = and(eq(posts.reel, true), await this.safety.sensitiveFilter(viewerId));
    if (scope === 'para-ti') return this.forYou(viewerId, cursor, reels);
    const followed = await this.follows.followingIds(viewerId, FOLLOWED_MAX);
    return this.chronological(
      viewerId,
      and(reels, inArray(posts.authorId, followed))!,
      cursor,
      FEED_PAGE_MAX,
    );
  }

  /**
   * Explorar (m-soc-explorar): lo más interesante de cuentas que aún no sigues, por interés si se
   * elige uno, y con el nivel de contenido sensible de quien mira (SOC-36).
   */
  async explore(viewerId: string, interest?: Interest, cursor?: string): Promise<PostPage> {
    const rank = () => this.rankExplore(viewerId, interest);
    const scope = await this.safety.recommendable(viewerId);
    return this.rankedPage(viewerId, cursor, PAGE_SIZE, rank, scope);
  }

  private async rankExplore(viewerId: string, interest?: Interest): Promise<Ranked[]> {
    const known = [viewerId, ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX))];
    const scope = and(
      notInArray(posts.authorId, known),
      interest ? inArray(posts.id, this.taggedWith([...INTERESTS[interest]])) : undefined,
      await this.safety.sensitiveFilter(viewerId),
    );
    const taste = await this.recommendations.taste(viewerId);
    return this.rank(viewerId, scope, { taste });
  }

  /** Publicaciones de un lugar, de la más reciente a la más antigua. */
  place(viewerId: string, name: string, cursor?: string): Promise<PostPage> {
    return this.chronological(viewerId, eq(posts.location, name), cursor);
  }

  /** Publicaciones que etiquetan un restaurante o una oferta, de la más reciente a la más antigua. */
  lumenTagged(viewerId: string, { kind, id }: LumenTagRef, cursor?: string): Promise<PostPage> {
    const tag = JSON.stringify({ kind, id });
    return this.chronological(viewerId, sql`${posts.lumenTag} @> ${tag}::jsonb`, cursor);
  }

  async hashtag(viewerId: string, tag: string): Promise<HashtagInfo> {
    const filter = await this.visibility.postFilter(viewerId);
    const [total] = await this.ctx.db
      .select({ n: count() })
      .from(postTags)
      .innerJoin(posts, eq(posts.id, postTags.postId))
      .where(and(eq(postTags.tag, tag), filter));
    const [following] = await this.ctx.db
      .select({ tag: hashtagFollows.tag })
      .from(hashtagFollows)
      .where(and(eq(hashtagFollows.accountId, viewerId), eq(hashtagFollows.tag, tag)));
    return { tag, posts: total?.n ?? 0, following: !!following };
  }

  async hashtagPosts(
    viewerId: string,
    tag: string,
    order: 'destacadas' | 'recientes',
    cursor?: string,
  ): Promise<PostPage> {
    const tagged = inArray(posts.id, this.taggedWith([tag]));
    if (order === 'recientes') return this.chronological(viewerId, tagged, cursor);
    return this.rankedPage(viewerId, cursor, PAGE_SIZE, () => this.rank(viewerId, tagged));
  }

  async followHashtag(accountId: string, tag: string, follow: boolean): Promise<HashtagInfo> {
    const mine = and(eq(hashtagFollows.accountId, accountId), eq(hashtagFollows.tag, tag));
    if (follow) {
      await this.ctx.db
        .insert(hashtagFollows)
        .values({ accountId, tag, createdAt: this.ctx.clock.now() })
        .onConflictDoNothing();
    } else {
      await this.ctx.db.delete(hashtagFollows).where(mine);
    }
    return this.hashtag(accountId, tag);
  }

  /** Olvida lo aprendido de alguien y lo que tenía ya ordenado: «Para ti» vuelve a empezar. */
  async resetTaste(accountId: string): Promise<void> {
    await this.safety.forgetNotInterested(accountId);
    await this.recommendations.reset(accountId);
    this.lists.forget(accountId);
  }

  async purge(accountId: string): Promise<void> {
    this.lists.forget(accountId);
    await this.ctx.db.delete(hashtagFollows).where(eq(hashtagFollows.accountId, accountId));
  }

  /** Lo de quien sigues y recomendaciones de cuentas públicas, por relevancia y frescura. */
  private forYou(
    viewerId: string,
    cursor?: string,
    scope?: SQL,
    limit = FEED_PAGE_MAX,
  ): Promise<PostPage> {
    return this.rankedPage(
      viewerId,
      cursor,
      limit,
      async () => {
        const [followedIds, tags, taste] = await Promise.all([
          this.follows.followingIds(viewerId, FOLLOWED_MAX),
          this.ctx.db
            .select({ tag: hashtagFollows.tag })
            .from(hashtagFollows)
            .where(eq(hashtagFollows.accountId, viewerId)),
          this.recommendations.taste(viewerId),
        ]);
        return this.rank(viewerId, scope, {
          taste,
          followed: new Set([viewerId, ...followedIds]),
          followedTags: new Set(tags.map((t) => t.tag)),
        });
      },
      scope,
    );
  }

  private taggedWith(tags: string[]) {
    return this.ctx.db
      .select({ id: postTags.postId })
      .from(postTags)
      .where(inArray(postTags.tag, tags));
  }

  private async chronological(
    viewerId: string,
    scope: SQL,
    cursor?: string,
    limit = PAGE_SIZE,
  ): Promise<PostPage> {
    const order = newestFirst(posts.createdAt, posts.id, cursor);
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(and(scope, await this.visibility.postFilter(viewerId), order.where))
      .orderBy(...order.orderBy)
      .limit(limit + 1);
    const page = pageOf(rows, (r) => r, limit);
    return { posts: await this.posts.hydrate(viewerId, page.rows), next: page.next };
  }

  /**
   * Ordena las candidatas recientes con la puntuación de `recommendations.ts`. Sin `taste` (páginas
   * de etiqueta) pesa solo la calidad y la frescura: ahí todo el mundo ve el mismo orden.
   */
  private async rank(
    viewerId: string,
    scope: SQL | undefined,
    { taste = NO_TASTE, followed = NOBODY, followedTags = NOBODY }: Preferences = {},
  ): Promise<Ranked[]> {
    const now = this.ctx.clock.now().getTime();
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const rows = await this.candidates(viewerId, scope, [...followed]);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [likeTotals, commentTotals, saveTotals, tags] = await Promise.all([
      countPerPost(this.ctx.db, 'likes', ids),
      countComments(this.ctx.db, ids, readableComments(this.ctx.db, viewerId, unseen)),
      countPerPost(this.ctx.db, 'saves', ids),
      this.recommendations.tagsOf(ids),
    ]);
    const day = Math.floor(now / DAY_MS);
    const personal = taste !== NO_TASTE;
    const ranked = rows
      .map((row) => {
        const postTags = tags.get(row.id) ?? [];
        const candidate = {
          id: row.id,
          authorId: row.authorId,
          ageHours: (now - row.createdAt.getTime()) / 3600_000,
          likes: likeTotals.get(row.id) ?? 0,
          comments: commentTotals.get(row.id) ?? 0,
          saves: saveTotals.get(row.id) ?? 0,
          tags: postTags,
          followed: followed.has(row.authorId),
          followedTag: postTags.some((tag) => followedTags.has(tag)),
        };
        // El azar solo entra en lo personal; 0,5 lo deja neutro.
        const chance = personal ? jitter(viewerId, row.id, day) : 0.5;
        return { row, authorId: row.authorId, score: scoreOf(candidate, taste, chance) };
      })
      .sort((a, b) => b.score - a.score || b.row.createdAt.getTime() - a.row.createdAt.getTime());
    return personal ? spread(ranked) : ranked;
  }

  /**
   * Lo publicado en los últimos días, con sitio aparte para quien sigues. Si es poco, se completa
   * con lo anterior: una comunidad tranquila no deja a nadie con el feed vacío.
   */
  private async candidates(
    viewerId: string,
    scope: SQL | undefined,
    followed: string[],
  ): Promise<PostRow[]> {
    const visible = and(scope, await this.visibility.postFilter(viewerId));
    const since = gt(posts.createdAt, new Date(this.ctx.clock.now().getTime() - RANKED_WINDOW_MS));
    const newest = (where: SQL | undefined, limit: number) =>
      this.ctx.db
        .select()
        .from(posts)
        .where(and(visible, where))
        .orderBy(desc(posts.createdAt))
        .limit(limit);
    const [recent, fromFollowed] = await Promise.all([
      newest(since, RANKED_CANDIDATES),
      followed.length
        ? newest(and(since, inArray(posts.authorId, followed)), FOLLOWED_CANDIDATES)
        : [],
    ]);
    const older = recent.length < PAGE_SIZE ? await newest(undefined, PAGE_SIZE) : [];
    return [...new Map([...recent, ...fromFollowed, ...older].map((r) => [r.id, r])).values()];
  }

  /** Una página de una lista por relevancia: se ordena al abrirla y las siguientes la continúan. */
  private async rankedPage(
    viewerId: string,
    cursor: string | undefined,
    limit: number,
    rank: () => Promise<Ranked[]>,
    scope?: SQL,
  ): Promise<PostPage> {
    const now = this.ctx.clock.now().getTime();
    const { list, offset } = decodeRanked(cursor);
    let listId = list;
    let ids = list && this.lists.find(viewerId, list, now);
    if (!ids) {
      ids = (await rank()).map(({ row }) => row.id);
      listId = ids.length > offset + limit ? this.lists.save(viewerId, ids, now) : null;
    }
    const end = offset + limit;
    const next = end < ids.length ? `${end}_${listId}` : null;
    return { posts: await this.loadInOrder(viewerId, ids.slice(offset, end), scope), next };
  }

  /**
   * Vuelve a mirar qué se puede ver: entre página y página alguien puede haber borrado o bloqueado,
   * o quien mira haber silenciado a una cuenta o dicho «No me interesa» (`scope`).
   */
  private async loadInOrder(viewerId: string, ids: string[], scope?: SQL): Promise<Post[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(and(inArray(posts.id, ids), scope, await this.visibility.postFilter(viewerId)));
    rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return this.posts.hydrate(viewerId, rows);
  }
}

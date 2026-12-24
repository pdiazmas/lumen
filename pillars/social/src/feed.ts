import {
  INTERESTS,
  type FeedMode,
  type HashtagInfo,
  type Interest,
  type PostPage,
  type ReelsScope,
  type LumenTagRef,
} from '@lumen/contracts';
import { and, count, desc, eq, gt, inArray, notInArray, sql, type SQL } from 'drizzle-orm';
import type { BestFriendsService } from './best-friends';
import type { SocialContext } from './context';
import { countPerPost } from './counts';
import type { FollowService } from './follows';
import { decodeOffset, newestFirst, offsetPage, PAGE_SIZE, pageOf } from './pagination';
import type { PostService } from './posts';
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
const FOLLOWED_MAX = 5000;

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
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly follows: FollowService,
    private readonly bestFriends: BestFriendsService,
    private readonly posts: PostService,
    private readonly safety: SafetyService,
    private readonly recommendations: RecommendationService,
  ) {}

  async feed(viewerId: string, mode: FeedMode, cursor?: string): Promise<PostPage> {
    if (mode === 'para-ti') return this.forYou(viewerId, cursor);
    const authors =
      mode === 'siguiendo'
        ? [viewerId, ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX))]
        : await this.bestFriends.ids(viewerId);
    return this.chronological(viewerId, inArray(posts.authorId, authors), cursor);
  }

  /**
   * Reels (m-soc-reels, SOC-05): como «Para ti», pero solo con publicaciones de un vídeo; con
   * `siguiendo`, los de las cuentas que se siguen, del más reciente al más antiguo.
   */
  async reels(viewerId: string, cursor?: string, scope: ReelsScope = 'para-ti'): Promise<PostPage> {
    const reels = and(eq(posts.reel, true), await this.safety.sensitiveFilter(viewerId));
    if (scope === 'para-ti') return this.forYou(viewerId, cursor, reels);
    const followed = await this.follows.followingIds(viewerId, FOLLOWED_MAX);
    return this.chronological(viewerId, and(reels, inArray(posts.authorId, followed))!, cursor);
  }

  /**
   * Explorar (m-soc-explorar): lo más interesante de cuentas que aún no sigues, por interés si se
   * elige uno, y con el nivel de contenido sensible de quien mira (SOC-36).
   */
  async explore(viewerId: string, interest?: Interest, cursor?: string): Promise<PostPage> {
    const known = [viewerId, ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX))];
    const scope = and(
      notInArray(posts.authorId, known),
      interest ? inArray(posts.id, this.taggedWith([...INTERESTS[interest]])) : undefined,
      await this.safety.sensitiveFilter(viewerId),
    );
    const taste = await this.recommendations.taste(viewerId);
    const ranked = await this.rank(viewerId, scope, new Set(), new Set(), taste);
    return this.rankedPage(viewerId, ranked, cursor);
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
    const ranked = await this.rank(viewerId, tagged, new Set(), new Set());
    return this.rankedPage(viewerId, ranked, cursor);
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

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(hashtagFollows).where(eq(hashtagFollows.accountId, accountId));
  }

  /** Lo de quien sigues y recomendaciones de cuentas públicas, por relevancia y frescura. */
  private async forYou(viewerId: string, cursor?: string, scope?: SQL): Promise<PostPage> {
    const followed = new Set([
      viewerId,
      ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX)),
    ]);
    const tags = await this.ctx.db
      .select({ tag: hashtagFollows.tag })
      .from(hashtagFollows)
      .where(eq(hashtagFollows.accountId, viewerId));
    const tagged = tags.length ? await this.taggedWith(tags.map((t) => t.tag)) : [];
    const taste = await this.recommendations.taste(viewerId);
    const ranked = await this.rank(
      viewerId,
      scope,
      followed,
      new Set(tagged.map((t) => t.id)),
      taste,
    );
    return this.rankedPage(viewerId, ranked, cursor);
  }

  private taggedWith(tags: string[]) {
    return this.ctx.db
      .select({ id: postTags.postId })
      .from(postTags)
      .where(inArray(postTags.tag, tags));
  }

  private async chronological(viewerId: string, scope: SQL, cursor?: string): Promise<PostPage> {
    const order = newestFirst(posts.createdAt, posts.id, cursor);
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(and(scope, await this.visibility.postFilter(viewerId), order.where))
      .orderBy(...order.orderBy)
      .limit(PAGE_SIZE + 1);
    const page = pageOf(rows, (r) => r);
    return { posts: await this.posts.hydrate(viewerId, page.rows), next: page.next };
  }

  /**
   * Ordena las candidatas recientes con la puntuación de `recommendations.ts`. Sin `taste` (páginas
   * de etiqueta) pesa solo la calidad y la frescura: ahí todo el mundo ve el mismo orden.
   */
  private async rank(
    viewerId: string,
    scope: SQL | undefined,
    followed: Set<string>,
    taggedIds: Set<string>,
    taste: Taste = NO_TASTE,
  ): Promise<Ranked[]> {
    const now = this.ctx.clock.now().getTime();
    const since = new Date(now - RANKED_WINDOW_MS);
    const rows = await this.ctx.db
      .select()
      .from(posts)
      .where(and(scope, gt(posts.createdAt, since), await this.visibility.postFilter(viewerId)))
      .orderBy(desc(posts.createdAt))
      .limit(RANKED_CANDIDATES);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [likeTotals, commentTotals, saveTotals, tags] = await Promise.all([
      countPerPost(this.ctx.db, 'likes', ids),
      countPerPost(this.ctx.db, 'comments', ids),
      countPerPost(this.ctx.db, 'saves', ids),
      this.recommendations.tagsOf(ids),
    ]);
    const day = Math.floor(now / DAY_MS);
    const personal = taste !== NO_TASTE;
    const ranked = rows
      .map((row) => {
        const candidate = {
          id: row.id,
          authorId: row.authorId,
          ageHours: (now - row.createdAt.getTime()) / 3600_000,
          likes: likeTotals.get(row.id) ?? 0,
          comments: commentTotals.get(row.id) ?? 0,
          saves: saveTotals.get(row.id) ?? 0,
          tags: tags.get(row.id) ?? [],
          followed: followed.has(row.authorId),
          followedTag: taggedIds.has(row.id),
        };
        // El azar solo entra en lo personal; 0,5 lo deja neutro.
        const chance = personal ? jitter(viewerId, row.id, day) : 0.5;
        return { row, authorId: row.authorId, score: scoreOf(candidate, taste, chance) };
      })
      .sort((a, b) => b.score - a.score || b.row.createdAt.getTime() - a.row.createdAt.getTime());
    return personal ? spread(ranked) : ranked;
  }

  private async rankedPage(viewerId: string, ranked: Ranked[], cursor?: string) {
    const { items, next } = offsetPage(ranked, decodeOffset(cursor));
    return {
      posts: await this.posts.hydrate(
        viewerId,
        items.map((r) => r.row),
      ),
      next,
    };
  }
}

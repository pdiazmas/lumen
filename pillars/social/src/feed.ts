import {
  INTERESTS,
  type FeedMode,
  type HashtagInfo,
  type Interest,
  type PostPage,
} from '@lumen/contracts';
import { and, count, desc, eq, gt, inArray, notInArray, type SQL } from 'drizzle-orm';
import type { BestFriendsService } from './best-friends';
import type { SocialContext } from './context';
import { countPerPost } from './counts';
import type { FollowService } from './follows';
import { decodeOffset, newestFirst, offsetPage, PAGE_SIZE, pageOf } from './pagination';
import type { PostService } from './posts';
import type { SafetyService } from './safety';
import { hashtagFollows, postTags, posts } from './schema';
import type { PostRow, Visibility } from './visibility';

const DAY_MS = 24 * 3600_000;
/** «Para ti» y «Destacadas» ordenan lo de los últimos días, no todo el historial. */
const RANKED_WINDOW_MS = 30 * DAY_MS;
const RANKED_CANDIDATES = 500;
const FOLLOWED_BOOST = 20;
const HASHTAG_BOOST = 10;
const FOLLOWED_MAX = 5000;

interface Ranked {
  row: PostRow;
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
  ) {}

  async feed(viewerId: string, mode: FeedMode, cursor?: string): Promise<PostPage> {
    if (mode === 'para-ti') return this.forYou(viewerId, cursor);
    const authors =
      mode === 'siguiendo'
        ? [viewerId, ...(await this.follows.followingIds(viewerId, FOLLOWED_MAX))]
        : await this.bestFriends.ids(viewerId);
    return this.chronological(viewerId, inArray(posts.authorId, authors), cursor);
  }

  /** Reels: como «Para ti», pero solo con publicaciones de un vídeo (m-soc-reels, SOC-05). */
  async reels(viewerId: string, cursor?: string): Promise<PostPage> {
    const scope = and(eq(posts.reel, true), await this.safety.sensitiveFilter(viewerId));
    return this.forYou(viewerId, cursor, scope);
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
    const ranked = await this.rank(viewerId, scope, new Set(), new Set());
    return this.rankedPage(viewerId, ranked, cursor);
  }

  /** Publicaciones de un lugar, de la más reciente a la más antigua. */
  place(viewerId: string, name: string, cursor?: string): Promise<PostPage> {
    return this.chronological(viewerId, eq(posts.location, name), cursor);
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
    const ranked = await this.rank(viewerId, scope, followed, new Set(tagged.map((t) => t.id)));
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
   * Puntuación sencilla y explicable: interacción (me gusta y comentarios), un empujón a lo de
   * quien sigues y a tus etiquetas, y caída con la antigüedad.
   */
  private async rank(
    viewerId: string,
    scope: SQL | undefined,
    followed: Set<string>,
    taggedIds: Set<string>,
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
    const [likeTotals, commentTotals] = await Promise.all([
      countPerPost(this.ctx.db, 'likes', ids),
      countPerPost(this.ctx.db, 'comments', ids),
    ]);
    return rows
      .map((row) => {
        const engagement = (likeTotals.get(row.id) ?? 0) + 2 * (commentTotals.get(row.id) ?? 0);
        const boost =
          (followed.has(row.authorId) ? FOLLOWED_BOOST : 0) +
          (taggedIds.has(row.id) ? HASHTAG_BOOST : 0);
        const ageHours = (now - row.createdAt.getTime()) / 3600_000;
        return { row, score: (engagement + boost + 1) / Math.pow(ageHours + 2, 1.2) };
      })
      .sort((a, b) => b.score - a.score || b.row.createdAt.getTime() - a.row.createdAt.getTime());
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

import type { ExploreSearch } from '@lumen/contracts';
import { and, count, desc, eq, ilike, isNotNull, like } from 'drizzle-orm';
import { withPhotos } from './cards';
import type { SocialContext } from './context';
import { postTags, posts } from './schema';
import type { Visibility } from './visibility';

const RESULTS_MAX = 10;
const USERNAME = /^@?[a-z0-9._]{2,35}$/;

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Buscar en Explorar: personas, etiquetas y lugares con publicaciones visibles (m-soc-explorar). */
export class SearchService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  async search(viewerId: string, query: string): Promise<ExploreSearch> {
    const q = query.trim().toLowerCase();
    const term = escapeLike(q.replace(/^[@#]/, ''));
    const visible = await this.visibility.postFilter(viewerId);
    const [accounts, tags, places] = await Promise.all([
      USERNAME.test(q) ? this.ctx.identity.search(viewerId, q) : [],
      this.ctx.db
        .select({ tag: postTags.tag, posts: count() })
        .from(postTags)
        .innerJoin(posts, eq(posts.id, postTags.postId))
        .where(and(like(postTags.tag, `${term}%`), visible))
        .groupBy(postTags.tag)
        .orderBy(desc(count()))
        .limit(RESULTS_MAX),
      this.ctx.db
        .select({ name: posts.location, posts: count() })
        .from(posts)
        .where(and(isNotNull(posts.location), ilike(posts.location, `%${term}%`), visible))
        .groupBy(posts.location)
        .orderBy(desc(count()))
        .limit(RESULTS_MAX),
    ]);
    return {
      accounts: await withPhotos(this.ctx, accounts.slice(0, RESULTS_MAX)),
      tags,
      places: places.flatMap((p) => (p.name ? [{ name: p.name, posts: p.posts }] : [])),
    };
  }
}

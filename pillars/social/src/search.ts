import { DirectorySearchQuerySchema, type ExploreSearch } from '@lumen/contracts';
import { containsWords, escapeLike } from '@lumen/search';
import { and, count, desc, eq, isNotNull, like } from 'drizzle-orm';
import { withPhotos } from './cards';
import type { SocialContext } from './context';
import { postTags, posts } from './schema';
import type { Visibility } from './visibility';

const RESULTS_MAX = 10;

/** Buscar en Explorar: personas, etiquetas y lugares con publicaciones visibles (m-soc-explorar). */
export class SearchService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  async search(viewerId: string, query: string): Promise<ExploreSearch> {
    const q = query.trim().normalize('NFC').toLowerCase();
    const term = escapeLike(q.replace(/^[@#]/, ''));
    const person = DirectorySearchQuerySchema.safeParse({ q });
    const visible = await this.visibility.postFilter(viewerId);
    const [accounts, tags, places] = await Promise.all([
      person.success && !q.startsWith('#') ? this.ctx.identity.search(viewerId, person.data.q) : [],
      this.ctx.db
        .select({ tag: postTags.tag, posts: count() })
        .from(postTags)
        .innerJoin(posts, eq(posts.id, postTags.postId))
        .where(and(like(postTags.tag, `${escapeLike(term)}%`), visible))
        .groupBy(postTags.tag)
        .orderBy(desc(count()))
        .limit(RESULTS_MAX),
      this.ctx.db
        .select({ name: posts.location, posts: count() })
        .from(posts)
        .where(and(isNotNull(posts.location), containsWords(posts.location, term), visible))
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

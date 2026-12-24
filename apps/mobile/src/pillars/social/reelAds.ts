import type { Post, ReelAd, ReelAds } from '@lumen/contracts';

/** Lo que va en cada pantalla del feed: una publicación o el anuncio que toca. */
export type FeedEntry = { key: string; post: Post; ad: ReelAd | null };

export const NO_ADS: ReelAds = { ads: [], every: 1 };

/**
 * Intercala un anuncio cada `every` publicaciones (EMP-06). Cada anuncio tiene su hueco fijo: al
 * ocultar uno, su hueco se cierra en vez de llenarse con el siguiente anuncio.
 */
export function withAds(
  posts: Post[],
  { ads, every }: ReelAds,
  hidden: ReadonlySet<string>,
): FeedEntry[] {
  return posts.flatMap((post, i) => {
    const entry: FeedEntry = { key: post.id, post, ad: null };
    const seen = i + 1;
    const ad = seen % every === 0 ? ads[seen / every - 1] : undefined;
    return ad && !hidden.has(ad.id) ? [entry, { key: `ad:${ad.id}`, post: ad.post, ad }] : [entry];
  });
}

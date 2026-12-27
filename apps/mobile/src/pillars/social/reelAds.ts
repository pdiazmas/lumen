import type { Post, ReelAd, ReelAds } from '@lumen/contracts';

/** Lo que va en cada pantalla del feed: una publicación o el anuncio que toca. */
export type FeedEntry = { key: string; post: Post; ad: ReelAd | null };

export const NO_ADS: ReelAds = { ads: [], every: 1 };

/**
 * Intercala un anuncio cada `every` publicaciones (EMP-06). Cada anuncio tiene su hueco fijo: al
 * ocultar uno, su hueco se cierra en vez de llenarse con el siguiente anuncio. El mismo vídeo no
 * sale dos veces, una como anuncio y otra como publicación: se queda la que se vio antes.
 */
export function withAds(
  posts: Post[],
  { ads, every }: ReelAds,
  hidden: ReadonlySet<string>,
): FeedEntry[] {
  const shown = new Set<string>();
  const entries: FeedEntry[] = [];
  const add = (entry: FeedEntry) => {
    if (shown.has(entry.post.id)) return;
    shown.add(entry.post.id);
    entries.push(entry);
  };
  posts.forEach((post, i) => {
    add({ key: post.id, post, ad: null });
    const seen = i + 1;
    const ad = seen % every === 0 ? ads[seen / every - 1] : undefined;
    if (ad && !hidden.has(ad.id)) add({ key: `ad:${ad.id}`, post: ad.post, ad });
  });
  return entries;
}

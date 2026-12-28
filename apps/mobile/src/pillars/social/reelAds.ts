import type { Post, ReelAd, ReelAds } from '@lumen/contracts';

/** Lo que va en cada pantalla del feed: una publicación o el anuncio que toca. */
export type FeedEntry = { key: string; post: Post; ad: ReelAd | null };

export const NO_ADS: ReelAds = { ads: [], every: 1 };

/**
 * Intercala un anuncio cada `every` publicaciones (EMP-06). Al ocultar uno,
 * su hueco se cierra en vez de llenarse con el siguiente. El mismo vídeo no sale dos veces, una como
 * anuncio y otra como publicación: si ya se vio, el hueco es para el siguiente anuncio.
 */
export function withAds(
  posts: Post[],
  { ads, every }: ReelAds,
  hidden: ReadonlySet<string>,
): FeedEntry[] {
  const shown = new Set<string>();
  const entries: FeedEntry[] = [];
  const waiting = [...ads];
  const add = (entry: FeedEntry) => {
    if (shown.has(entry.post.id)) return;
    shown.add(entry.post.id);
    entries.push(entry);
  };
  posts.forEach((post, i) => {
    add({ key: post.id, post, ad: null });
    if ((i + 1) % every) return;
    while (waiting[0] && shown.has(waiting[0].post.id)) waiting.shift();
    const ad = waiting.shift();
    if (ad && !hidden.has(ad.id)) add({ key: `ad:${ad.id}`, post: ad.post, ad });
  });
  return entries;
}

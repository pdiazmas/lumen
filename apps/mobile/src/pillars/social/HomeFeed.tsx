import type { ReactElement } from 'react';
import { postsApi } from './api';
import { PostList } from './PostList';
import { StoryTray } from './StoryTray';

/** Si Social no responde, Inicio sigue enseñando lo de los demás pilares. */
const loadFeed = (cursor: string | null) =>
  postsApi.feed('para-ti', cursor).catch(() => ({ posts: [], next: null }));

/**
 * Lo que Social aporta al feed de Inicio (TRV-02): las historias y las publicaciones de «Para ti»,
 * con las tarjetas de los demás pilares intercaladas.
 */
export default function SocialHomeFeed({
  cards,
  empty,
}: {
  cards: ReactElement[];
  /** Qué enseñar si no hay publicaciones. */
  empty: ReactElement;
}) {
  return (
    <>
      <StoryTray />
      <PostList load={loadFeed} refreshOnFocus between={cards} empty={empty} />
    </>
  );
}

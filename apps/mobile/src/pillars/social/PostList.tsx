import type { Post, PostPage } from '@lumen/contracts';
import { Button, EmptyState, Text, space } from '@lumen/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { PhotoGrid } from './PhotoGrid';
import { PostCard } from './PostCard';

/** Lista paginada de publicaciones, en tarjetas o en cuadrícula. */
export function PostList({
  load,
  grid,
  empty,
  refreshOnFocus,
}: {
  load: (cursor: string | null) => Promise<PostPage>;
  grid?: boolean;
  /** Portadas: al volver a la pantalla se pide lo nuevo, salvo que ya se hayan cargado más páginas. */
  refreshOnFocus?: boolean;
  empty: { title: string; text?: string };
}) {
  const { t } = useTranslation();
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await load(cursor);
      return { items: page.posts, next: page.next };
    },
    [load],
  );
  const { items, setItems, next, loaded, failed, reload, more } = usePaged<Post>(fetchPage);
  // Con más páginas cargadas no se recarga: se perdería el sitio por el que se iba leyendo.
  const extended = useRef(false);
  const focusedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (refreshOnFocus && focusedBefore.current && !extended.current) reload();
      focusedBefore.current = true;
    }, [refreshOnFocus, reload]),
  );
  const loadMore = () => {
    extended.current = true;
    more();
  };
  const removed = (id: string) => setItems((current) => current.filter((p) => p.id !== id));
  return (
    <>
      {failed ? <Text tone="danger">{t('social.loadFailed')}</Text> : null}
      {loaded && !items.length ? (
        <EmptyState icon="galeria" title={empty.title} text={empty.text} />
      ) : null}
      {grid ? (
        <PhotoGrid posts={items} />
      ) : (
        <View style={{ gap: space[8] }}>
          {items.map((post) => (
            <PostCard key={post.id} post={post} onRemoved={() => removed(post.id)} />
          ))}
        </View>
      )}
      {next ? <Button label={t('social.loadMore')} variant="ghost" onPress={loadMore} /> : null}
    </>
  );
}

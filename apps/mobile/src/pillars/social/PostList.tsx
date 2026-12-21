import type { Post, PostPage } from '@lumen/contracts';
import { Button, EmptyState, Text, space } from '@lumen/ui';
import { useCallback } from 'react';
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
}: {
  load: (cursor: string | null) => Promise<PostPage>;
  grid?: boolean;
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
  const { items, setItems, next, loaded, failed, more } = usePaged<Post>(fetchPage);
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
      {next ? <Button label={t('social.loadMore')} variant="ghost" onPress={more} /> : null}
    </>
  );
}

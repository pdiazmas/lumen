import type { Post, PostPage } from '@lumen/contracts';
import { EmptyState, StatusText, Text } from '@lumen/ui';
import { useFocusEffect } from 'expo-router';
import { isValidElement, useCallback, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadMore } from '@/shell/LoadMore';
import { LoadError } from '@/shell/LoadError';
import { useOnScreenEnd } from '@/shell/Screen';
import { useDeletedPosts } from './deletedPosts';
import { useQuietedAuthor } from './quietedAuthors';
import { GridSkeleton, PhotoGrid } from './PhotoGrid';
import { PostCard } from './PostCard';
import { PostSkeleton } from './PostSkeleton';

/** Las primeras se cargan sin esperar a medir dónde están. */
const EAGER = 2;

/** Lista paginada de publicaciones, en tarjetas o en cuadrícula. */
export function PostList({
  load,
  grid,
  empty,
  refreshOnFocus,
  mixed,
  round = 0,
}: {
  load: (cursor: string | null) => Promise<PostPage>;
  grid?: boolean;
  /** Portadas: al volver a la pantalla se pide lo nuevo, salvo que ya se hayan cargado más páginas. */
  refreshOnFocus?: boolean;
  /** De muchas cuentas: al silenciar o bloquear a una, lo suyo sale sin esperar a recargar. */
  mixed?: boolean;
  /** Al subir (tirar para recargar) se pide desde el principio, sin quitar lo que se ve. */
  round?: number;
  /** Qué enseñar sin publicaciones: un título con su texto o un contenido propio. */
  empty: { title: string; text?: string } | ReactElement;
}) {
  const { t } = useTranslation();
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await load(cursor);
      return { items: page.posts, next: page.next };
    },
    [load],
  );
  const paged = usePaged<Post>(fetchPage);
  const { items: all, setItems, next, loaded, failed, stale, reload, more } = paged;
  useQuietedAuthor((id) => {
    if (mixed) setItems((now) => now.filter((p) => p.author.accountId !== id));
  });
  const deleted = useDeletedPosts();
  const items = useMemo(() => all.filter((post) => !deleted.has(post.id)), [all, deleted]);
  // Con más páginas cargadas no se recarga: se perdería el sitio por el que se iba leyendo.
  const extended = useRef(false);
  const focusedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (refreshOnFocus && focusedBefore.current && !extended.current) reload();
      focusedBefore.current = true;
    }, [refreshOnFocus, reload]),
  );
  const seen = useRef(round);
  useEffect(() => {
    if (seen.current === round) return;
    seen.current = round;
    extended.current = false;
    reload();
  }, [round, reload]);
  const loadMore = useCallback(() => {
    extended.current = true;
    more();
  }, [more]);
  // Al llegar al final se pide la página siguiente sin tocar nada; el botón queda como alternativa.
  useOnScreenEnd(next ? loadMore : null);
  const removed = (id: string) => setItems((current) => current.filter((p) => p.id !== id));
  return (
    <>
      {failed ? <LoadError onRetry={reload} /> : null}
      <StatusText variant="bodySm" tone="inkMuted" message={stale ? t('common.stale') : null} />
      {!loaded && !failed ? grid ? <GridSkeleton /> : <PostSkeleton /> : null}
      {loaded && !items.length ? (
        isValidElement(empty) ? (
          empty
        ) : (
          <EmptyState icon="galeria" title={empty.title} text={empty.text} />
        )
      ) : null}
      {grid ? (
        <PhotoGrid posts={items} />
      ) : (
        <View>
          {items.map((post, i) => (
            <PostCard
              key={post.id}
              post={post}
              lazy={i >= EAGER}
              onRemoved={() => removed(post.id)}
            />
          ))}
        </View>
      )}
      <LoadMore {...paged} more={loadMore} />
      {!grid && !next && items.length ? (
        <Text variant="bodySm" tone="inkSubtle" style={{ textAlign: 'center' }}>
          {t('social.caughtUp')}
        </Text>
      ) : null}
    </>
  );
}

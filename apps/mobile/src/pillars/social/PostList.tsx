import type { Post, PostPage } from '@lumen/contracts';
import { EmptyState, StatusText, Text, space, useTheme } from '@lumen/ui';
import { useFocusEffect } from 'expo-router';
import {
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactElement,
} from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadMore } from '@/shell/LoadMore';
import { LoadError } from '@/shell/LoadError';
import { useOnScreenEnd } from '@/shell/Screen';
import { useDeletedPosts } from './deletedPosts';
import { GridSkeleton, PhotoGrid } from './PhotoGrid';
import { PostCard } from './PostCard';
import { PostSkeleton } from './PostSkeleton';

/** Cada cuántas publicaciones se intercala una tarjeta de `between`. */
const BETWEEN_EVERY = 2;

/** Las primeras se cargan sin esperar a medir dónde están. */
const EAGER = 2;

/** Lista paginada de publicaciones, en tarjetas o en cuadrícula. */
export function PostList({
  load,
  grid,
  empty,
  refreshOnFocus,
  round = 0,
  between = [],
}: {
  load: (cursor: string | null) => Promise<PostPage>;
  grid?: boolean;
  /** Portadas: al volver a la pantalla se pide lo nuevo, salvo que ya se hayan cargado más páginas. */
  refreshOnFocus?: boolean;
  /** Al subir (tirar para recargar) se pide desde el principio, sin quitar lo que se ve. */
  round?: number;
  /** Qué enseñar sin publicaciones: un título con su texto o un contenido propio. */
  empty: { title: string; text?: string } | ReactElement;
  /** Inicio: tarjetas de otros pilares, una cada dos publicaciones; las que sobran van al final. */
  between?: ReactElement[];
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await load(cursor);
      return { items: page.posts, next: page.next };
    },
    [load],
  );
  const paged = usePaged<Post>(fetchPage);
  const { items: all, setItems, next, loaded, failed, stale, reload, more } = paged;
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
        <View style={{ gap: skin ? 0 : space[6] }}>
          {items.map((post, i) => (
            <Fragment key={post.id}>
              <PostCard post={post} lazy={i >= EAGER} onRemoved={() => removed(post.id)} />
              {i % BETWEEN_EVERY === 0 ? between[i / BETWEEN_EVERY] : null}
            </Fragment>
          ))}
          {items.length ? between.slice(Math.ceil(items.length / BETWEEN_EVERY)) : null}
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

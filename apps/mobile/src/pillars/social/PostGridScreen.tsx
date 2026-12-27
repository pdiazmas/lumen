import { EmptyState } from '@lumen/ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { PostList } from './PostList';

type Load = ComponentProps<typeof PostList>['load'];

/**
 * Rejilla de publicaciones de un sitio (un lugar, un restaurante o una oferta etiquetados). Si el
 * enlace llega sin a qué se refiere no hay nada que pedir: se dice que no existe, no que falla la
 * conexión.
 */
export function PostGridScreen({
  title,
  load,
  emptyText,
}: {
  title: string;
  /** Sin esto, el enlace no dice de qué son las publicaciones. */
  load: Load | null;
  emptyText?: string;
}) {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={title || t('social.posts')} leading={<BackButton />} />}>
      {load ? (
        <PostList
          grid
          refreshOnFocus
          load={load}
          empty={{ title: t('social.noPosts'), text: emptyText }}
        />
      ) : (
        <EmptyState icon="buscar" title={t('errors.notFound')} />
      )}
    </Screen>
  );
}

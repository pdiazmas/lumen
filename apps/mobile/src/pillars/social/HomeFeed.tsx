import { Button, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useVisibleRefresh } from '@/api/visible';
import { SectionTitle } from '@/shell/ListSection';
import { postsApi } from './api';
import { PostCard } from './PostCard';
import { useQuietedAuthor } from './quietedAuthors';
import { StoryTray } from './StoryTray';

/** Publicaciones recomendadas que caben en Inicio; el resto se ve en Social. */
const SHOWN = 3;

const loadFirst = () => postsApi.feed('para-ti');

/**
 * Lo que Social aporta a Inicio (TRV-02): arriba las historias y, al final, «Para ti» con unas
 * pocas publicaciones recomendadas dentro de la propia página. Nada se abre a pantalla completa
 * por desplazarse (Pau, 24-12): para seguir viendo está el botón que lleva a Social. Entre las dos
 * cosas va lo de los demás pilares (`children`), que siguen ahí si Social no responde. Volver a
 * Inicio no cambia las publicaciones que se estaban leyendo; tirar para recargar, sí.
 */
export default function SocialHomeFeed({
  children,
  empty,
}: {
  children: ReactNode;
  /** Qué enseñar si no hay nada recomendado todavía. */
  empty: ReactElement;
}) {
  const { t } = useTranslation();
  const { data, reload } = useResource(loadFirst);
  useVisibleRefresh(reload);
  useQuietedAuthor(() => void reload());
  const posts = data?.posts.slice(0, SHOWN) ?? [];
  return (
    <>
      <StoryTray />
      {children}
      {posts.length ? (
        <View style={{ gap: space[3] }}>
          <SectionTitle>{t('home.forYou')}</SectionTitle>
          {posts.map((post) => (
            <PostCard key={post.id} post={post} onRemoved={reload} />
          ))}
          <Button
            label={t('home.moreInSocial')}
            variant="secondary"
            block
            onPress={() => router.navigate('/social')}
          />
        </View>
      ) : data ? (
        empty
      ) : null}
    </>
  );
}

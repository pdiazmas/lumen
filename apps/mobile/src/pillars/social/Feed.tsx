import type { FeedMode } from '@lumen/contracts';
import { Button, EmptyState, IconButton } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HeaderTabs } from '@/shell/HeaderTabs';
import { useIsDesktop } from '@/shell/useLayout';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi, storiesApi } from './api';
import { PostList } from './PostList';
import { StoryTray } from './StoryTray';

const MODES: { key: FeedMode; label: string }[] = [
  { key: 'para-ti', label: 'social.forYou' },
  { key: 'siguiendo', label: 'social.followingFeed' },
  { key: 'amigos', label: 'social.friendsFeed' },
];

/** Lo que se ve el indicador de recarga: la lista nueva ya se está pidiendo debajo. */
const REFRESH_SHOWN_MS = 600;

/** Feed: Para ti, Siguiendo (cronológico) y Amigos (m-soc-feed, SOC-11). Portada del pilar. */
export default function Feed() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const [mode, setMode] = useState<FeedMode>('para-ti');
  // Tirar hacia abajo vuelve a pedir el feed y las historias desde el principio.
  const [round, setRound] = useState(0);
  const load = useCallback((cursor: string | null) => postsApi.feed(mode, cursor), [mode]);
  // Cambiar de función es lo que vuelve a pedir las historias, sin quitar las que se ven.
  const loadTray = useMemo(
    () => () => storiesApi.tray(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round],
  );
  const refresh = useCallback(async () => {
    setRound((n) => n + 1);
    await new Promise((done) => setTimeout(done, REFRESH_SHOWN_MS));
  }, []);
  return (
    <Screen
      tight
      onRefresh={refresh}
      testID="lumen-pillar-module:social"
      header={
        <ScreenHeader
          title={t('nav.social')}
          big
          // Los modos del feed van en la cabecera, donde estaba el título: una fila menos.
          brand={
            <HeaderTabs
              label={t('social.feedModes')}
              items={MODES.map((m) => ({ key: m.key, label: t(m.label) }))}
              active={mode}
              onChange={setMode}
            />
          }
          actions={
            <>
              {/* Explorar y Crear están en la barra de Social; en ordenador no hay barra. */}
              {desktop ? (
                <>
                  <IconButton
                    icon="buscar"
                    label={t('social.explore')}
                    onPress={() => router.push('/social/explorar')}
                  />
                  <IconButton
                    icon="anadir"
                    label={t('social.newPost')}
                    onPress={() => router.push('/social/crear')}
                  />
                </>
              ) : null}
              <IconButton
                icon="me-gusta"
                size={26}
                label={t('social.activity')}
                onPress={() => router.push('/social/actividad')}
              />
              <IconButton
                icon="enviar"
                size={26}
                label={t('social.messages')}
                onPress={() => router.push('/mensajes')}
              />
            </>
          }
        />
      }
    >
      <StoryTray load={loadTray} />
      <PostList
        key={mode}
        round={round}
        load={load}
        refreshOnFocus
        mixed
        empty={
          mode === 'amigos' ? (
            <EmptyState
              icon="social"
              title={t('social.emptyFriends')}
              text={t('social.emptyFriendsText')}
              action={
                <Button
                  label={t('social.bestFriends')}
                  onPress={() => router.push('/social/mejores-amigos')}
                />
              }
            />
          ) : (
            <EmptyState
              icon="galeria"
              title={t('social.emptyFeed')}
              text={t('social.emptyFeedText')}
              action={
                <Button
                  label={t('social.explore')}
                  onPress={() => router.navigate('/social/explorar')}
                />
              }
            />
          )
        }
      />
    </Screen>
  );
}

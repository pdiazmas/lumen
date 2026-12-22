import type { FeedMode } from '@lumen/contracts';
import { Chip, IconButton, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { useIsDesktop } from '@/shell/useLayout';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { PostList } from './PostList';
import { StoryTray } from './StoryTray';

const MODES: { key: FeedMode; label: string }[] = [
  { key: 'para-ti', label: 'social.forYou' },
  { key: 'siguiendo', label: 'social.followingFeed' },
  { key: 'amigos', label: 'social.friendsFeed' },
];

/** Feed: Para ti, Siguiendo (cronológico) y Amigos (m-soc-feed, SOC-11). Portada del pilar. */
export default function Feed() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const [mode, setMode] = useState<FeedMode>('para-ti');
  const load = useCallback((cursor: string | null) => postsApi.feed(mode, cursor), [mode]);
  return (
    <Screen
      testID="lumen-pillar-module:social"
      header={
        <ScreenHeader
          title={t('nav.social')}
          big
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
                label={t('social.activity')}
                onPress={() => router.push('/social/actividad')}
              />
              <IconButton
                icon="chat"
                label={t('social.messages')}
                onPress={() => router.push('/mensajes')}
              />
              <IconButton
                icon="perfil"
                label={t('social.myProfile')}
                onPress={() => router.push('/social/perfil')}
              />
            </>
          }
        />
      }
    >
      <StoryTray />
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space[2] }}
      >
        {MODES.map((m) => (
          <Chip
            key={m.key}
            label={t(m.label)}
            selected={mode === m.key}
            onPress={() => setMode(m.key)}
          />
        ))}
        <Chip label={t('social.reels')} onPress={() => router.push('/social/reels')} />
      </ScrollView>
      <PostList
        key={mode}
        load={load}
        refreshOnFocus
        empty={{ title: t('social.emptyFeed'), text: t('social.emptyFeedText') }}
      />
    </Screen>
  );
}

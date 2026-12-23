import type { FeedMode } from '@lumen/contracts';
import { Chip, IconButton, Text, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useIsDesktop } from '@/shell/useLayout';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { PostList } from './PostList';
import { StoryTray } from './StoryTray';
import { HorizontalRow } from '@/shell/HorizontalRow';

const MODES: { key: FeedMode; label: string }[] = [
  { key: 'para-ti', label: 'social.forYou' },
  { key: 'siguiendo', label: 'social.followingFeed' },
  { key: 'amigos', label: 'social.friendsFeed' },
];

/** La marca de la portada, como el logo de Órbita: letra de titulares y el punto en el color de acento. */
function Wordmark() {
  const { t } = useTranslation();
  const { skin } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel={t('nav.social')}
      maxFontSizeMultiplier={1.2}
      style={{ fontFamily: skin?.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.8 }}
    >
      {t('nav.social').toLowerCase()}
      <Text style={{ fontFamily: skin?.display, fontSize: 28, color: skin?.accent }}>.</Text>
    </Text>
  );
}

/** Feed: Para ti, Siguiendo (cronológico) y Amigos (m-soc-feed, SOC-11). Portada del pilar. */
export default function Feed() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const [mode, setMode] = useState<FeedMode>('para-ti');
  const load = useCallback((cursor: string | null) => postsApi.feed(mode, cursor), [mode]);
  return (
    <Screen
      tight
      testID="lumen-pillar-module:social"
      header={
        <ScreenHeader
          title={t('nav.social')}
          big
          brand={<Wordmark />}
          // La barra de Social no lleva la vuelta a LUMEN: está aquí, junto a la marca.
          rootLeading={
            <IconButton
              icon="atras"
              label={t('social.backToLumen')}
              onPress={() => router.dismissTo('/inicio')}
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
      <StoryTray />
      <View style={{ paddingVertical: space[2] }}>
        <HorizontalRow>
          {MODES.map((m) => (
            <Chip
              key={m.key}
              label={t(m.label)}
              selected={mode === m.key}
              onPress={() => setMode(m.key)}
            />
          ))}
        </HorizontalRow>
      </View>
      <PostList
        key={mode}
        load={load}
        refreshOnFocus
        empty={{ title: t('social.emptyFeed'), text: t('social.emptyFeedText') }}
      />
    </Screen>
  );
}

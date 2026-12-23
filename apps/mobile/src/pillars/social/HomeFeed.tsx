import type { Post } from '@lumen/contracts';
import { Text, onMedia, radius, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useOnScreenEnd } from '@/shell/Screen';
import { postsApi } from './api';
import { MediaImage } from './MediaImage';
import { StoryTray } from './StoryTray';

/** Parte de la pantalla que ocupa el asomo de «Para ti»: lo bastante para que haya que bajar. */
const PEEK_SHARE = 0.55;

/** Si Social no responde, Inicio sigue enseñando lo de los demás pilares. */
const loadFirst = () => postsApi.feed('para-ti').catch(() => ({ posts: [], next: null }));
const openForYou = () => router.push('/social/para-ti');

/** La primera publicación recomendada, asomando: al tocarla o seguir bajando se abre el feed. */
function Peek({ post }: { post: Post }) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const cover = post.media[0];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('home.openForYou')}
      onPress={openForYou}
      style={({ pressed }) => ({
        height: height * PEEK_SHARE,
        borderRadius: radius.lg,
        overflow: 'hidden',
        justifyContent: 'flex-end',
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {cover ? (
        <MediaImage
          id={cover.id}
          poster
          style={{ position: 'absolute', width: '100%', height: '100%' }}
        />
      ) : null}
      <View style={{ padding: space[4] }}>
        <Text variant="titleMd" style={onMedia}>
          {t('home.forYou')}
        </Text>
        <Text variant="bodySm" style={onMedia}>
          {t('home.keepScrolling')}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * Lo que Social aporta a Inicio (TRV-02): arriba las historias y, al final, el asomo de «Para ti».
 * Inicio no enseña publicaciones: al seguir bajando se abre el feed a pantalla completa. Entre las
 * dos cosas va lo de los demás pilares (`children`).
 */
export default function SocialHomeFeed({
  children,
  empty,
}: {
  children: ReactNode;
  /** Qué enseñar si no hay nada recomendado todavía. */
  empty: ReactElement;
}) {
  const { data } = useResource(loadFirst);
  const first = data?.posts[0];
  useOnScreenEnd(first ? openForYou : null);
  return (
    <>
      <StoryTray />
      {children}
      {first ? <Peek post={first} /> : data ? empty : null}
    </>
  );
}

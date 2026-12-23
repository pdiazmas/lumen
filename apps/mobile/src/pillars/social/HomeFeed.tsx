import type { Post } from '@lumen/contracts';
import { Button, Text, onMedia, radius, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useOnScreenPull } from '@/shell/Screen';
import { postsApi } from './api';
import { MediaImage } from './MediaImage';
import { StoryTray } from './StoryTray';

/** Parte de la pantalla que ocupa el asomo de «Para ti»: se ve entero sin tapar lo demás. */
const PEEK_SHARE = 0.4;

/** Si Social no responde, Inicio sigue enseñando lo de los demás pilares. */
const loadFirst = () => postsApi.feed('para-ti').catch(() => ({ posts: [], next: null }));
const openForYou = () => router.push('/social/para-ti');

/**
 * La primera publicación recomendada, asomando: dice de quién es y solo su botón abre el feed.
 * La tarjeta entera no es un botón, para que deslizar el dedo por encima no la abra sin querer.
 */
function Peek({ post }: { post: Post }) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const cover = post.media[0];
  return (
    <View
      style={{
        height: height * PEEK_SHARE,
        borderRadius: radius.lg,
        overflow: 'hidden',
        justifyContent: 'space-between',
      }}
    >
      {cover ? (
        <MediaImage
          id={cover.id}
          poster
          style={{ position: 'absolute', width: '100%', height: '100%' }}
        />
      ) : null}
      <View style={{ padding: space[4] }}>
        <Text variant="bodySm" style={onMedia}>
          {t('home.fromSocial', { name: post.author.username })}
        </Text>
      </View>
      <View style={{ padding: space[4], gap: space[2] }}>
        <Text variant="titleMd" style={onMedia}>
          {t('home.forYou')}
        </Text>
        {post.caption ? (
          <Text variant="bodySm" style={onMedia} numberOfLines={2}>
            {post.caption}
          </Text>
        ) : null}
        <View style={{ alignSelf: 'flex-start' }}>
          <Button label={t('home.openForYou')} variant="secondary" small onPress={openForYou} />
        </View>
        <Text variant="caption" style={onMedia}>
          {t('home.keepScrolling')}
        </Text>
      </View>
    </View>
  );
}

/**
 * Lo que Social aporta a Inicio (TRV-02): arriba las historias y, al final, el asomo de «Para ti».
 * Inicio no enseña publicaciones: el feed a pantalla completa se abre con el botón de la tarjeta o
 * tirando más allá del final, ya con la tarjeta entera a la vista (llegar al final no basta, que
 * saltaba sin querer). Entre las dos cosas va lo de los demás pilares (`children`).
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
  useOnScreenPull(first ? openForYou : null);
  return (
    <>
      <StoryTray />
      {children}
      {first ? <Peek post={first} /> : data ? empty : null}
      {/* Aire al final: el botón de la tarjeta no queda bajo la barra de pestañas. */}
      {first ? <View style={{ height: space[8] }} /> : null}
    </>
  );
}

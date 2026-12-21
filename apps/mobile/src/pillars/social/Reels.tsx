import type { Post } from '@lumen/contracts';
import { EmptyState, IconButton, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePaged } from '@/api/usePaged';
import { BackButton } from '@/shell/BackButton';
import { ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { PostActions, PostAuthor, usePostCard } from './PostCard';
import { nameOf } from './ProfileHeader';
import { RichText } from './RichText';
import { SocialVideo } from './SocialVideo';

/** Un reel a pantalla: vídeo con sonido, autora, música y acciones (m-soc-reels). */
function ReelItem({
  post: initial,
  active,
  height,
}: {
  post: Post;
  active: boolean;
  height: number;
}) {
  const { t } = useTranslation();
  const card = usePostCard(initial);
  const { post } = card;
  const media = post.media[0];
  const sound = post.music
    ? `${post.music.title} · ${post.music.artist}`
    : t('social.originalSound', { name: nameOf(post.author) });
  return (
    <View style={{ height, gap: space[2], paddingBottom: space[4] }}>
      {media ? (
        <SocialVideo
          media={media}
          active={active}
          muted={false}
          label={t('social.reelOf', { name: nameOf(post.author) })}
          style={{ flex: 1, borderRadius: 16, overflow: 'hidden' }}
        />
      ) : null}
      <PostAuthor card={card} meta={sound} />
      <RichText text={post.caption} />
      <PostActions card={card} />
      {card.sheets}
    </View>
  );
}

/** Reels: vídeos verticales recomendados, uno tras otro (m-soc-reels, SOC-05). */
export default function Reels() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const load = useCallback(async (cursor: string | null) => {
    const page = await postsApi.reels(cursor);
    return { items: page.posts, next: page.next };
  }, []);
  const { items, more, loaded } = usePaged(load);
  const window = useWindowDimensions();
  const [height, setHeight] = useState(window.height * 0.7);
  const [active, setActive] = useState(0);
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
      const first = viewableItems[0];
      if (first?.index != null) setActive(first.index);
    },
    [],
  );
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0, paddingTop: insets.top }}>
      <ScreenHeader
        title={t('social.reels')}
        leading={<BackButton />}
        actions={
          <IconButton
            icon="camara"
            label={t('social.camera')}
            onPress={() => router.push('/social/camara')}
          />
        }
      />
      <View
        style={{ flex: 1, paddingHorizontal: space[5] }}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      >
        {loaded && !items.length ? (
          <EmptyState icon="video" title={t('social.noReels')} text={t('social.noReelsText')} />
        ) : null}
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          onEndReached={more}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          renderItem={({ item, index }) => (
            <ReelItem post={item} active={index === active} height={height} />
          )}
        />
      </View>
    </View>
  );
}

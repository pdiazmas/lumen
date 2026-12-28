import type { HashtagQuery } from '@lumen/contracts';
import { Button, ModeSwitcher, Text, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useNotedAction } from '@/shell/FailureNote';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { PostList } from './PostList';

type Order = HashtagQuery['order'];

/** Página de una etiqueta: recuento, seguir, destacadas y recientes (m-soc-hashtag, SOC-30). */
export default function Hashtag() {
  const { t } = useTranslation();
  const { tag = '' } = useLocalSearchParams<{ tag: string }>();
  const loadInfo = useCallback(() => postsApi.hashtag(tag), [tag]);
  const { data: info, reload } = useFocusedResource(loadInfo);
  const [order, setOrder] = useState<Order>('destacadas');
  const load = useCallback(
    (cursor: string | null) => postsApi.hashtagPosts(tag, order, cursor),
    [tag, order],
  );
  const follow = useNotedAction(async () => {
    await postsApi.followHashtag(tag, !info?.following);
    await reload();
  });
  return (
    <Screen header={<ScreenHeader title={`#${tag}`} leading={<BackButton />} />}>
      {info ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text variant="titleSm" style={{ flex: 1 }}>
            {t('social.hashtagPosts', { count: info.posts })}
          </Text>
          <Button
            label={t(info.following ? 'social.followingButton' : 'social.follow')}
            variant="secondary"
            small
            loading={follow.busy}
            onPress={() => void follow.run()}
          />
        </View>
      ) : null}
      <ModeSwitcher
        modes={[
          { key: 'destacadas', label: t('social.featured') },
          { key: 'recientes', label: t('social.recent') },
        ]}
        active={order}
        onChange={(key) => setOrder(key as Order)}
      />
      <PostList key={order} grid load={load} empty={{ title: t('social.noPosts') }} />
    </Screen>
  );
}

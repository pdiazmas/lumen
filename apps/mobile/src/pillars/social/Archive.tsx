import type { Story } from '@lumen/contracts';
import { EmptyState, ModeSwitcher, Text, onMedia, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { discoveryApi, storiesApi } from './api';
import { MediaImage } from './MediaImage';
import { PostList } from './PostList';

type Tab = 'stories' | 'posts';

/** Historias pasadas, con su fecha: se abren en el visor. */
function StoryArchive() {
  const { t } = useTranslation();
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const { data, failed, reload } = useFocusedResource(storiesApi.mine);
  const past = (data?.stories ?? []).filter((s: Story) => new Date(s.expiresAt) <= new Date());
  if (failed && !data) return <LoadError onRetry={reload} />;
  if (!data) return <Loading />;
  if (!past.length) return <EmptyState icon="galeria" title={t('social.noArchive')} />;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {past.map((story) => (
        <Pressable
          key={story.id}
          accessibilityRole="button"
          accessibilityLabel={t('social.storyOfDay', { date: date(story.createdAt) })}
          onPress={() =>
            router.push({ pathname: '/social/historias', params: { historia: story.id } })
          }
          style={{ width: '31%', aspectRatio: 9 / 16, borderRadius: 12, overflow: 'hidden' }}
        >
          <MediaImage id={story.media.id} poster style={{ width: '100%', height: '100%' }} />
          <View style={{ position: 'absolute', left: space[2], bottom: space[2] }}>
            <Text variant="label" style={onMedia}>
              {date(story.createdAt)}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Archivo (m-soc-archivo, SOC-33): historias pasadas y publicaciones ocultas, solo para ti. */
export default function Archive() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('stories');
  return (
    <Screen header={<ScreenHeader title={t('social.archiveTitle')} leading={<BackButton />} />}>
      <ModeSwitcher
        modes={[
          { key: 'stories', label: t('social.storiesTab') },
          { key: 'posts', label: t('social.postsTab') },
        ]}
        active={tab}
        onChange={(key) => setTab(key as Tab)}
      />
      <Text tone="inkMuted">{t('social.archiveText')}</Text>
      {tab === 'stories' ? (
        <StoryArchive />
      ) : (
        <PostList
          grid
          refreshOnFocus
          load={discoveryApi.archived}
          empty={{ title: t('social.noArchive') }}
        />
      )}
    </Screen>
  );
}

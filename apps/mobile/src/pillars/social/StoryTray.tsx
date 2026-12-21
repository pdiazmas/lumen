import type { StoryRing } from '@lumen/contracts';
import { space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { useSession } from '@/state/session';
import { storiesApi } from './api';
import { nameOf } from './profileName';
import { StoryBubble } from './StoryBubble';
import { useFocusedResource } from '@/api/useFocusedResource';

const openStories = (accountId: string) =>
  router.push({ pathname: '/social/historias', params: { autor: accountId } });

/** Fila de historias del feed (m-soc-feed, SOC-08): «Tu historia» y después quien sigues. */
export function StoryTray() {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id);
  const { data } = useFocusedResource(storiesApi.tray);
  const rings = data?.rings ?? [];
  const own = rings.find((r) => r.author.accountId === me);
  const others = rings.filter((r) => r !== own);
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: space[3] }}
    >
      <StoryBubble
        name={t('social.yourStory')}
        label={t('social.yourStory')}
        photo={own ? (own.stories.at(-1)?.media.id ?? null) : 'nueva'}
        ring={!!own}
        onPress={() =>
          own ? openStories(own.author.accountId) : router.push('/social/nueva-historia')
        }
      />
      {others.map((ring: StoryRing) => (
        <StoryBubble
          key={ring.author.accountId}
          name={nameOf(ring.author)}
          label={ring.author.displayName?.split(' ')[0] ?? ring.author.username}
          photo={ring.author.photo}
          ring={!ring.seen}
          onPress={() => openStories(ring.author.accountId)}
        />
      ))}
    </ScrollView>
  );
}

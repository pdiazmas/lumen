import type { StoryRing } from '@lumen/contracts';
import { space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSession } from '@/state/session';
import { storiesApi } from './api';
import { nameOf } from './profileName';
import { StoryBubble } from './StoryBubble';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { useScreenMargin } from '@/shell/Screen';

/** Separación entre historias en Órbita. */
const TRAY_GAP = 14;

const openStories = (accountId: string) =>
  router.push({ pathname: '/social/historias', params: { autor: accountId } });

/** Fila de historias del feed (m-soc-feed, SOC-08): «Tu historia» y después quien sigues. */
export function StoryTray({ load = storiesApi.tray }: { load?: typeof storiesApi.tray }) {
  const { t } = useTranslation();
  const { colors, skin } = useTheme();
  const margin = useScreenMargin();
  const account = useSession((s) => s.account);
  const me = account?.id;
  const { data } = useFocusedResource(load);
  const rings = data?.rings ?? [];
  const own = rings.find((r) => r.author.accountId === me);
  const others = rings.filter((r) => r !== own);
  const row = (
    <HorizontalRow gap={skin ? TRAY_GAP : space[3]}>
      <StoryBubble
        // Las iniciales son las de la persona, no las de «Tu historia».
        name={account?.displayName ?? account?.username ?? t('social.yourStory')}
        label={t('social.yourStory')}
        spoken={t(own ? 'social.story.openOwn' : 'social.story.add')}
        photo={own ? (own.stories.at(-1)?.media.id ?? null) : null}
        ring={!!own}
        state={own?.seen ? 'seen' : 'unseen'}
        add={!own}
        onPress={() =>
          own ? openStories(own.author.accountId) : router.push('/social/nueva-historia')
        }
      />
      {others.map((ring: StoryRing) => (
        <StoryBubble
          key={ring.author.accountId}
          name={nameOf(ring.author)}
          label={ring.author.displayName?.split(' ')[0] ?? ring.author.username}
          spoken={t(ring.seen ? 'social.story.seen' : 'social.story.unseen', {
            name: nameOf(ring.author),
          })}
          photo={ring.author.photo}
          ring={skin ? true : !ring.seen}
          state={ring.seen ? 'seen' : 'unseen'}
          onPress={() => openStories(ring.author.accountId)}
        />
      ))}
    </HorizontalRow>
  );
  if (!skin) return row;
  // Órbita: la fila va entre dos líneas finas, con 12 px de aire arriba y abajo.
  return (
    <View
      style={{
        marginHorizontal: -margin,
        paddingHorizontal: margin,
        paddingVertical: space[3],
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      }}
    >
      {row}
    </View>
  );
}

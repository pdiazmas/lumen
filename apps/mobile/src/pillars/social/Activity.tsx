import type { ActivityItem } from '@lumen/contracts';
import { Avatar, Button, EmptyState, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { discoveryApi, postsApi, socialApi } from './api';
import { FollowButton } from './FollowButton';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';

const DAY = 86_400_000;
type Period = 'today' | 'thisWeek' | 'earlier';

const periodOf = (iso: string, now: number): Period => {
  const age = now - new Date(iso).getTime();
  return age < DAY ? 'today' : age < 7 * DAY ? 'thisWeek' : 'earlier';
};

function describe(item: ActivityItem, t: TFunction) {
  switch (item.kind) {
    case 'like': {
      const name = nameOf(item.actors[0]!);
      return item.others
        ? t('social.likedMany', { name, count: item.others })
        : t('social.likedOne', { name });
    }
    case 'comment':
      return t('social.commented', { name: nameOf(item.actor) });
    case 'mention':
      return t(item.storyId ? 'social.mentionedStory' : 'social.mentioned', {
        name: nameOf(item.actor),
      });
    case 'follow':
      return t('social.followed', { name: nameOf(item.actor) });
    case 'collab':
      return t('social.collabInvite', { name: nameOf(item.actor) });
  }
}

function ActivityRow({
  item,
  last,
  onChange,
}: {
  item: ActivityItem;
  last: boolean;
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const actor = item.kind === 'like' ? item.actors[0]! : item.actor;
  const text = item.kind === 'comment' || item.kind === 'mention' ? item.text : '';
  const subtitle = text || timeAgo(item.at);
  const collab = (postId: string, accept: boolean) =>
    discoveryApi
      .answerCollab(postId, accept)
      .then(onChange)
      .catch(() => undefined);
  const open = () => {
    if (item.kind === 'mention' && item.storyId) {
      router.push({ pathname: '/social/historias', params: { historia: item.storyId } });
    } else if (item.kind !== 'follow' && item.postId) {
      const params =
        item.kind === 'comment' ? { id: item.postId, comentarios: '1' } : { id: item.postId };
      router.push({ pathname: '/social/publicacion/[id]', params });
    } else {
      router.push({ pathname: '/social/perfil/[usuario]', params: { usuario: actor.username } });
    }
  };
  return (
    <ListItem
      leading={<Avatar name={nameOf(actor)} verified={actor.verified} />}
      title={describe(item, t)}
      subtitle={subtitle}
      last={last}
      onPress={open}
      trailing={
        item.kind === 'follow' ? (
          <FollowButton accountId={item.actor.accountId} state={item.actor.following} />
        ) : item.kind === 'collab' ? (
          <RequestActions
            onAccept={() => void collab(item.postId, true)}
            onDecline={() => void collab(item.postId, false)}
          />
        ) : undefined
      }
    />
  );
}

/**
 * Actividad: solicitudes, invitaciones de coautoría, me gusta, comentarios, menciones y
 * seguidores (m-soc-actividad).
 */
export default function Activity() {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(postsApi.activity);
  const now = Date.now();
  const periods: Period[] = ['today', 'thisWeek', 'earlier'];
  const answer = async (accountId: string, accept: boolean) => {
    await (accept ? socialApi.accept(accountId) : socialApi.decline(accountId));
    await reload();
  };
  return (
    <Screen header={<ScreenHeader title={t('social.activity')} leading={<BackButton />} />}>
      {data?.requests.length ? (
        <View>
          <Text variant="titleSm">{t('social.activityRequests')}</Text>
          {data.requests.map((p, i) => (
            <ListItem
              key={p.accountId}
              leading={<Avatar name={nameOf(p)} verified={p.verified} />}
              title={nameOf(p)}
              subtitle={`@${p.username}`}
              last={i === data.requests.length - 1}
              trailing={
                <RequestActions
                  onAccept={() => void answer(p.accountId, true).catch(() => undefined)}
                  onDecline={() => void answer(p.accountId, false).catch(() => undefined)}
                />
              }
            />
          ))}
        </View>
      ) : null}
      {data && !data.items.length && !data.requests.length ? (
        <EmptyState icon="notificacion" title={t('social.noActivity')} />
      ) : null}
      {periods.map((period) => {
        const items = (data?.items ?? []).filter((item) => periodOf(item.at, now) === period);
        if (!items.length) return null;
        return (
          <View key={period}>
            <Text variant="titleSm">{t(`social.${period}`)}</Text>
            {items.map((item, i) => (
              <ActivityRow
                key={`${item.kind}-${item.at}-${i}`}
                item={item}
                last={i === items.length - 1}
                onChange={reload}
              />
            ))}
          </View>
        );
      })}
    </Screen>
  );
}

function RequestActions({ onAccept, onDecline }: { onAccept: () => void; onDecline: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', gap: space[1] }}>
      <Button label={t('social.accept')} variant="solid" small onPress={onAccept} />
      <Button label={t('social.decline')} variant="secondary" small onPress={onDecline} />
    </View>
  );
}

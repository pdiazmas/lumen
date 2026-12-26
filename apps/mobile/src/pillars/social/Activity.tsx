import type { ActivityItem } from '@lumen/contracts';
import { Button, Chip, EmptyState, ListItem, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { PersonAvatar } from './PersonAvatar';
import { PersonRow } from './PersonRow';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { discoveryApi, postsApi, socialApi } from './api';
import { FollowButton } from './FollowButton';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';

const DAY = 86_400_000;
type Period = 'today' | 'thisWeek' | 'earlier';
type Kind = ActivityItem['kind'];
/** Orden de los filtros; solo salen los tipos de los que hay algo. */
const KINDS: Kind[] = ['like', 'comment', 'mention', 'follow', 'collab'];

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
      leading={<PersonAvatar person={actor} />}
      title={describe(item, t)}
      subtitle={subtitle}
      last={last}
      onPress={open}
      trailingControl={item.kind === 'follow' || item.kind === 'collab'}
      trailing={
        item.kind === 'follow' ? (
          <FollowButton
            accountId={item.actor.accountId}
            state={item.actor.following}
            name={nameOf(item.actor)}
          />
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
  const { data, failed, reload } = useFocusedResource(postsApi.activity);
  const [kind, setKind] = useState<Kind | null>(null);
  const all = data?.items ?? [];
  const kinds = KINDS.filter((k) => all.some((item) => item.kind === k));
  const shown = kind ? all.filter((item) => item.kind === kind) : all;
  const now = Date.now();
  const periods: Period[] = ['today', 'thisWeek', 'earlier'];
  const answer = async (accountId: string, accept: boolean) => {
    await (accept ? socialApi.accept(accountId) : socialApi.decline(accountId));
    await reload();
  };
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.activity')} leading={<BackButton />} />}
    >
      {kinds.length > 1 ? (
        <HorizontalRow>
          <Chip label={t('social.all')} selected={!kind} onPress={() => setKind(null)} />
          {kinds.map((k) => (
            <Chip
              key={k}
              label={t(`social.activityFilter.${k}`)}
              selected={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </HorizontalRow>
      ) : null}
      {data?.requests.length && !kind ? (
        <View>
          <SectionTitle>{t('social.activityRequests')}</SectionTitle>
          {data.requests.map((p, i) => (
            <PersonRow
              key={p.accountId}
              person={p}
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
        const items = shown.filter((item) => periodOf(item.at, now) === period);
        if (!items.length) return null;
        return (
          <View key={period}>
            <SectionTitle>{t(`social.${period}`)}</SectionTitle>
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

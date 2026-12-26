import type { Activity as ActivityList, ActivityItem } from '@lumen/contracts';
import { Button, Chip, EmptyState, ListItem, radius, size, space } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { PersonAvatar } from './PersonAvatar';
import { PersonRow } from './PersonRow';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { dayOf } from '@/shell/days';
import { useNotedAction } from '@/shell/FailureNote';
import { useSession } from '@/state/session';
import { useTimeAgo } from '@/shell/useFormatDate';
import { discoveryApi, postsApi, socialApi } from './api';
import { FollowButton } from './FollowButton';
import { MediaImage } from './MediaImage';
import { openProfile } from './navigation';
import { nameOf } from './profileName';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';

const WEEK = 7 * 86_400_000;
/** Las solicitudes que manda el servidor aquí; si hay más, se ven todas en su lista. */
const REQUESTS_SHOWN = 50;
/** Miniatura de la publicación de la que se habla. */
const COVER = { width: size.touch, height: size.touch, borderRadius: radius.sm } as const;
type Period = 'today' | 'thisWeek' | 'earlier';
type Kind = ActivityItem['kind'];
/** Que acepten tu solicitud llega aparte y se enseña con lo demás, entre los seguidores. */
type Accepted = { kind: 'accepted' } & NonNullable<ActivityList['accepted']>[number];
type Entry = ActivityItem | Accepted;
const filterOf = (entry: Entry): Kind => (entry.kind === 'accepted' ? 'follow' : entry.kind);

function entriesOf(data: ActivityList | null): Entry[] {
  const accepted = (data?.accepted ?? []).map((a): Entry => ({ kind: 'accepted', ...a }));
  return [...(data?.items ?? []), ...accepted].sort((a, b) => b.at.localeCompare(a.at));
}
/** Orden de los filtros; solo salen los tipos de los que hay algo. */
const KINDS: Kind[] = ['like', 'comment', 'mention', 'follow', 'collab'];

const periodOf = (iso: string, now: Date): Period => {
  if (dayOf(iso, now) === 'today') return 'today';
  return now.getTime() - new Date(iso).getTime() < WEEK ? 'thisWeek' : 'earlier';
};

function describe(item: Entry, t: TFunction) {
  switch (item.kind) {
    case 'like': {
      const name = nameOf(item.actors[0]!);
      const more = item.others + item.actors.length - 1;
      return more ? t('social.likedMany', { name, count: more }) : t('social.likedOne', { name });
    }
    case 'comment':
      return t('social.commented', { name: nameOf(item.actor) });
    case 'mention':
      return t(item.storyId ? 'social.mentionedStory' : 'social.mentioned', {
        name: nameOf(item.actor),
      });
    case 'follow':
      return t('social.followed', { name: nameOf(item.actor) });
    case 'accepted':
      return t('social.acceptedYou', { name: nameOf(item.actor) });
    case 'collab':
      return t('social.collabInvite', { name: nameOf(item.actor) });
  }
}

function ActivityRow({
  item,
  last,
  onChange,
}: {
  item: Entry;
  last: boolean;
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const actor = item.kind === 'like' ? item.actors[0]! : item.actor;
  const text = item.kind === 'comment' || item.kind === 'mention' ? item.text : '';
  const cover = 'cover' in item ? item.cover : 'preview' in item ? item.preview : null;
  const subtitle = [text, timeAgo(item.at)].filter(Boolean).join(' · ');
  const open = () => {
    if (item.kind === 'mention' && item.storyId) {
      router.push({ pathname: '/social/historias', params: { historia: item.storyId } });
    } else if ('postId' in item && item.postId) {
      const params =
        item.kind === 'comment' ? { id: item.postId, comentarios: '1' } : { id: item.postId };
      router.push({ pathname: '/social/publicacion/[id]', params });
    } else {
      openProfile(actor.username);
    }
  };
  const row = (
    <ListItem
      leading={<PersonAvatar person={actor} />}
      title={describe(item, t)}
      fullText
      subtitle={subtitle}
      last={last || item.kind === 'collab'}
      onPress={open}
      trailingControl={item.kind === 'follow'}
      trailing={
        item.kind === 'follow' ? (
          <FollowButton
            accountId={item.actor.accountId}
            state={item.actor.following}
            name={nameOf(item.actor)}
            isPrivate={item.actor.private}
          />
        ) : cover ? (
          <MediaImage id={cover} poster style={COVER} />
        ) : undefined
      }
    />
  );
  if (item.kind !== 'collab') return row;
  // Los botones van debajo: al lado, en un móvil estrecho no cabía ni el nombre.
  return (
    <View style={{ gap: space[1], paddingBottom: space[3] }}>
      {row}
      <RequestActions
        name={nameOf(item.actor)}
        onAnswer={async (accept) => {
          await discoveryApi.answerCollab(item.postId, accept);
          await onChange();
        }}
      />
    </View>
  );
}

/**
 * Actividad: solicitudes, invitaciones de coautoría, me gusta, comentarios, menciones y
 * seguidores (m-soc-actividad).
 */
export default function Activity() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(postsApi.activity);
  const me = useSession((s) => s.account?.id ?? '');
  const [picked, setKind] = useState<Kind | null>(null);
  const all = entriesOf(data);
  const kinds = KINDS.filter((k) => all.some((item) => filterOf(item) === k));
  // Al recargar puede no quedar nada del filtro elegido: vuelve a salir todo.
  const kind = picked && kinds.includes(picked) ? picked : null;
  const shown = kind ? all.filter((item) => filterOf(item) === kind) : all;
  const now = new Date();
  const periods: Period[] = ['today', 'thisWeek', 'earlier'];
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
              onPress={() => openProfile(p.username)}
              last={i === data.requests.length - 1}
              trailing={
                <RequestActions
                  name={nameOf(p)}
                  onAnswer={async (accept) => {
                    await (accept ? socialApi.accept(p.accountId) : socialApi.decline(p.accountId));
                    await reload();
                  }}
                />
              }
            />
          ))}
          {data.requests.length >= REQUESTS_SHOWN ? (
            <Button
              label={t('social.allRequests')}
              variant="ghost"
              onPress={() =>
                router.push({
                  pathname: '/social/personas/[id]',
                  params: { id: me, lista: 'solicitudes' },
                })
              }
            />
          ) : null}
        </View>
      ) : null}
      {data && !all.length && !data.requests.length ? (
        <EmptyState
          icon="notificacion"
          title={t('social.noActivity')}
          text={t('social.noActivityText')}
          action={
            <Button
              label={t('social.explore')}
              variant="secondary"
              onPress={() => router.push('/social/explorar')}
            />
          }
        />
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

/** Aceptar o rechazar. Cada fila lleva lo suyo: contestar a dos seguidas no pierde la segunda. */
function RequestActions({
  name,
  onAnswer,
}: {
  name: string;
  onAnswer: (accept: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const answer = useNotedAction(onAnswer);
  return (
    <View style={{ flexDirection: 'row', gap: space[1] }}>
      <Button
        label={t('social.accept')}
        accessibilityLabel={`${t('social.accept')}, ${name}`}
        variant="solid"
        small
        loading={answer.busy}
        onPress={() => void answer.run(true)}
      />
      <Button
        label={t('social.decline')}
        accessibilityLabel={`${t('social.decline')}, ${name}`}
        variant="secondary"
        small
        disabled={answer.busy}
        onPress={() => void answer.run(false)}
      />
    </View>
  );
}

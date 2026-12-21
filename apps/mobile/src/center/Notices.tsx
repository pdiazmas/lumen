import type { Notice, NoticeTopic } from '@lumen/contracts';
import { Avatar, Chip, EmptyState, IconButton, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { centerApi } from './api';
import { noticeTarget, noticeText, TOPIC_ICONS } from './text';

type Day = 'today' | 'yesterday' | 'earlier';
const DAY_MS = 86_400_000;

/** Hoy, ayer o antes, según el día del móvil. */
function dayOf(iso: string, now: Date): Day {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = new Date(iso).getTime();
  if (at >= startOfToday) return 'today';
  return at >= startOfToday - DAY_MS ? 'yesterday' : 'earlier';
}

function NoticeRow({ notice, last }: { notice: Notice; last: boolean }) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const { title, subtitle } = noticeText(notice, t, useEuros());
  const [actor] = notice.actors;
  const when = dayOf(notice.at, new Date()) === 'earlier' ? date(notice.at) : time(notice.at);
  return (
    <ListItem
      title={title}
      subtitle={subtitle}
      icon={actor ? undefined : TOPIC_ICONS[notice.topic]}
      leading={
        actor ? (
          <Avatar name={actor.displayName ?? actor.username} verified={actor.verified} />
        ) : undefined
      }
      trailing={
        <Text variant="bodySm" tone="inkMuted">
          {when}
        </Text>
      }
      last={last}
      onPress={() => router.push(noticeTarget(notice))}
    />
  );
}

/**
 * Centro de avisos (m-trv-notificaciones, TRV-04): avisos de todos los pilares por día, con filtro
 * por pilar. Al abrirlo quedan vistos.
 */
export function Notices() {
  const { t } = useTranslation();
  const [topic, setTopic] = useState<NoticeTopic | null>(null);
  const load = useCallback(async () => {
    const found = await centerApi.notices();
    if (found.unread) await centerApi.markSeen();
    return found.notices;
  }, []);
  const { data, failed } = useFocusedResource(load);
  const topics = [...new Set(data?.map((n) => n.topic))];
  const shown = data?.filter((n) => !topic || n.topic === topic) ?? [];
  const now = new Date();
  const days = (['today', 'yesterday', 'earlier'] as const).flatMap((day) => {
    const list = shown.filter((n) => dayOf(n.at, now) === day);
    return list.length ? [{ day, list }] : [];
  });
  return (
    <Screen
      header={
        <ScreenHeader
          big
          title={t('nav.notificaciones')}
          leading={<BackButton />}
          actions={
            <IconButton
              icon="ajustes"
              label={t('center.settings')}
              onPress={() => router.push('/ajustes/notificaciones')}
            />
          }
        />
      }
    >
      {topics.length > 1 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: space[2] }}
        >
          <Chip label={t('center.all')} selected={!topic} onPress={() => setTopic(null)} />
          {topics.map((k) => (
            <Chip
              key={k}
              label={t(`center.topic.${k}`)}
              selected={topic === k}
              onPress={() => setTopic(k)}
            />
          ))}
        </ScrollView>
      ) : null}
      {failed ? <EmptyState icon="sin-conexion" title={t('center.loadFailed')} /> : null}
      {data && !shown.length ? (
        <EmptyState icon="notificacion" title={t('center.empty')} text={t('center.emptyText')} />
      ) : null}
      {days.map(({ day, list }) => (
        <ListSection key={day} title={t(`center.${day}`)}>
          <View>
            {list.map((n, i) => (
              <NoticeRow key={n.id} notice={n} last={i === list.length - 1} />
            ))}
          </View>
        </ListSection>
      ))}
    </Screen>
  );
}

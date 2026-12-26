import type { Notice, NoticeTopic } from '@lumen/contracts';
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  SecurityAlert,
  Text,
  useUiLabels,
} from '@lumen/ui';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { joinList } from '@/shell/joinList';
import { centerApi } from './api';
import { noticesUnread, useFreshResource } from './fresh';
import { noticeTarget, noticeText, TOPIC_ICONS } from './text';
import { newestOf } from './useNewNotices';
import { dayOf, groupByDay } from '@/shell/days';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { useToday } from '@/shell/useToday';

function NoticeRow({ notice, last }: { notice: Notice; last: boolean }) {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const day = useFormatDate({ day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const { title, subtitle } = noticeText(notice, t, { euros: useEuros(), date: day });
  const [actor] = notice.actors;
  const { verified } = useUiLabels();
  const when = dayOf(notice.at, useToday()) === 'earlier' ? date(notice.at) : time(notice.at);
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
      accessibilityLabel={[actor?.verified ? `${title}, ${verified}` : title, subtitle, when].join(
        '. ',
      )}
      last={last}
      // Qué ha pasado va al final de la frase: cortada no se entiende.
      fullText
      onPress={() => router.navigate(noticeTarget(notice))}
    />
  );
}

/**
 * Centro de avisos (m-trv-notificaciones, TRV-04): avisos de todos los pilares por día, con filtro
 * por pilar. Quedan vistos los que se enseñan mientras está delante: debajo de otra pantalla, o si se
 * sale antes de que carguen, no. Si un pilar no contesta, se dice cuál y no se marca nada, para que
 * los suyos no se den por vistos sin haberse enseñado.
 */
export function Notices() {
  const { t } = useTranslation();
  const [topic, setTopic] = useState<NoticeTopic | null>(null);
  const { data, failed, reload } = useFreshResource(centerApi.notices);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || !data?.unread || data.failed?.length) return;
    const until = newestOf(data.notices);
    if (!until) return;
    // Si no se puede marcar, la lista ya se ha leído y se enseña igual.
    void centerApi.markSeen(until).then(
      () => noticesUnread(0),
      () => undefined,
    );
  }, [data, focused]);
  const today = useToday();
  const topics = [...new Set(data?.notices.map((n) => n.topic))];
  // Si ya no queda ningún aviso del pilar filtrado, vuelven todos: el filtro vacío no se podría quitar.
  const filter = topic && topics.includes(topic) ? topic : null;
  const shown = data?.notices.filter((n) => !filter || n.topic === filter) ?? [];
  const missing = data?.failed ?? [];
  const days = groupByDay(shown, (n) => n.at, today);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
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
        <HorizontalRow>
          <Chip label={t('center.all')} selected={!filter} onPress={() => setTopic(null)} />
          {topics.map((k) => (
            <Chip
              key={k}
              label={t(`center.topic.${k}`)}
              selected={filter === k}
              onPress={() => setTopic(k)}
            />
          ))}
        </HorizontalRow>
      ) : null}
      {missing.length ? (
        <SecurityAlert
          title={t('center.missing', {
            topics: joinList(
              missing.map((k) => t(`center.topic.${k}`)),
              t,
            ),
          })}
          text={t('center.missingText')}
          actions={
            <Button
              label={t('common.retry')}
              variant="secondary"
              small
              onPress={() => void reload()}
            />
          }
        />
      ) : null}
      {data && !shown.length && !missing.length ? (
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

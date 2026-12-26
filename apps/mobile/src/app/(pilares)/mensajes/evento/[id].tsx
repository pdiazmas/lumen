import type { Rsvp } from '@lumen/contracts';
import { Avatar, Badge, Chip, ListItem, StatusText, Text, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { HiddenGate } from '@/features/messaging/HiddenGate';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { useNames } from '@/features/messaging/RichContent';
import { useChatParams } from '@/features/messaging/useChatParams';
import { cancelEventReminders, scheduleEventReminders } from '@/messaging/reminders';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { hasBody, type WithBody } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

const ANSWERS = [
  ['yes', 'going'],
  ['maybe', 'maybe'],
  ['no', 'notGoing'],
] as const satisfies [Rsvp, string][];

function EventScreen({
  runtime,
  message,
}: {
  runtime: MessagingRuntime;
  message: WithBody<'event'>;
}) {
  const { t } = useTranslation();
  const when = useFormatDate({ dateStyle: 'full', timeStyle: 'short' });
  const { title, startsAt, place } = message.body.event;
  const answers = Object.entries(message.rsvps ?? {});
  const names = useNames(answers.map(([id]) => id));
  const answer = useAction(async (value: Rsvp) => {
    await runtime.rsvp(message, value);
    if (value === 'no') await cancelEventReminders(message.id);
    else
      await scheduleEventReminders(message.id, startsAt, {
        day: t('messages.reminderDay'),
        hour: t('messages.reminderHour'),
      });
  });
  const mine = message.rsvps?.[runtime.accountId];
  const { peerId, mode } = message;
  // Contestar a una solicitud diría que se ha leído (MSG-33).
  const readChat = useCallback((r: MessagingRuntime) => r.chat(peerId, mode), [peerId, mode]);
  const accepted = useMessagingData(readChat)?.accepted;

  return (
    <Screen
      header={<ScreenHeader title={t('messages.groupEvent')} leading={<BackButton />} />}
      footer={
        accepted && (
          <View style={{ gap: space[2] }}>
            <StatusText message={answer.error} />
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'center',
                gap: space[2],
              }}
            >
              {ANSWERS.map(([value, key]) => (
                <Chip
                  key={value}
                  label={t(`messages.${key}`)}
                  selected={mine === value}
                  onPress={mine === value ? undefined : () => void answer.run(value)}
                />
              ))}
            </View>
          </View>
        )
      }
    >
      <Text variant="titleLg">{title}</Text>
      <View>
        <ListItem icon="calendario" title={when(startsAt)} />
        {place ? <ListItem icon="ubicacion" title={place} /> : null}
        <ListItem
          icon="notificacion"
          title={t('messages.reminder')}
          subtitle={t('messages.reminderSub')}
          last
        />
      </View>
      {answers.length ? (
        <ListSection title={t('messages.attendance')}>
          <View>
            {answers.map(([id, value], i) => (
              <ListItem
                key={id}
                leading={<Avatar name={names[i] ?? ''} />}
                title={names[i] ?? ''}
                trailing={
                  <Badge
                    label={t(`messages.rsvp_${value}`)}
                    align="center"
                    tone={value === 'yes' ? 'success' : 'neutral'}
                  />
                }
                last={i === answers.length - 1}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
    </Screen>
  );
}

/** Evento del grupo (m-msg-evento, MSG-14): asistencia y recordatorios en el móvil. */
export default function Evento() {
  const { t } = useTranslation();
  const { peerId: messageId } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  const read = useCallback(
    (r: MessagingRuntime) => (messageId ? r.message(messageId) : Promise.resolve(null)),
    [messageId],
  );
  const message = useMessagingData(read);
  if (runtime && message && hasBody(message, 'event'))
    return (
      <HiddenGate runtime={runtime} peerId={message.peerId} mode={message.mode}>
        <EventScreen runtime={runtime} message={message} />
      </HiddenGate>
    );
  return <MessagingFallback title={t('messages.groupEvent')} />;
}

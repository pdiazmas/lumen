import { EVENT_ANSWERS, IdSchema, type SocialEvent } from '@lumen/contracts';
import { Badge, Button, ListItem, Text } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { EventPot } from './EventPot';
import { eventsApi } from './eventsApi';
import { useEventTexts } from './eventTexts';
import { leave, openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { nameOf } from './profileName';

const REFRESH_MS = 10_000;

/**
 * Un evento (SOC-22): cuándo y dónde, quién va, responder a la invitación y el bote común. Solo lo
 * ven quien organiza y a quien se invita.
 */
export default function EventDetail() {
  const { t } = useTranslation();
  const texts = useEventTexts();
  const id = IdSchema.safeParse(useLocalSearchParams<{ id?: string }>().id);
  const eventId = id.success ? id.data : '';
  const load = useCallback(() => eventsApi.get(eventId), [eventId]);
  const { data, failed, missing, reload } = useResource(load);
  const [event, setEvent] = useState<SocialEvent | null>(null);
  useEffect(() => setEvent(data), [data]);
  // Las respuestas y el bote cambian mientras se mira: se vuelve a pedir cada pocos segundos.
  useEffect(() => {
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  const [cancelling, setCancelling] = useState(false);
  const reply = useAction(async (answer: (typeof EVENT_ANSWERS)[number]) => {
    setEvent(await eventsApi.reply(eventId, answer));
  });
  const cancel = async () => {
    await eventsApi.cancel(eventId);
    leave();
  };
  return (
    <Screen
      onRefresh={reload}
      loading={!event}
      failed={failed && !missing && !event}
      missing={missing && !event}
      header={<ScreenHeader title={t('social.events.one')} leading={<BackButton />} />}
    >
      {event ? (
        <>
          <Text variant="titleMd" accessibilityRole="header">
            {event.title}
          </Text>
          <View>
            <ListItem icon="calendario" title={texts.when(event)} />
            <ListItem icon="ubicacion" title={event.place} />
            <ListItem
              leading={<PersonAvatar person={event.host} />}
              title={nameOf(event.host)}
              subtitle={t('social.events.host')}
              onPress={() => openProfile(event.host.username)}
              last
            />
          </View>
          {event.description ? <Text>{event.description}</Text> : null}
          {event.cancelled ? <ErrorText>{t('social.events.cancelledText')}</ErrorText> : null}
          {!event.hosting && !event.cancelled ? (
            <Choice
              title={t('social.events.reply')}
              options={EVENT_ANSWERS}
              value={event.answer}
              label={(answer) => t(`social.events.answer.${answer}`)}
              onChange={(answer) => void reply.run(answer)}
            />
          ) : null}
          {reply.error ? <ErrorText>{reply.error}</ErrorText> : null}
          <EventPot event={event} onChanged={setEvent} />
          <ListSection title={t('social.events.guestCount', { count: event.guests.length })}>
            {event.guests.map(({ profile, answer }, i) => (
              <ListItem
                key={profile.accountId}
                leading={<PersonAvatar person={profile} />}
                title={nameOf(profile)}
                trailing={
                  <Badge
                    label={t(`social.events.answer.${answer ?? 'pending'}`)}
                    tone={answer === 'voy' ? 'success' : 'neutral'}
                  />
                }
                last={i === event.guests.length - 1}
              />
            ))}
          </ListSection>
          {event.hosting && !event.cancelled ? (
            <Button
              label={t('social.events.cancel')}
              variant="danger"
              onPress={() => setCancelling(true)}
            />
          ) : null}
        </>
      ) : null}
      {cancelling ? (
        <ConfirmSheet
          title={t('social.events.cancel')}
          danger
          text={t('social.events.cancelText')}
          onConfirm={cancel}
          onClose={() => setCancelling(false)}
        />
      ) : null}
    </Screen>
  );
}

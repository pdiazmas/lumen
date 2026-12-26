import { EVENT_ANSWERS, EVENT_GUESTS_MAX, type SocialEvent } from '@lumen/contracts';
import { Badge, Button, ListItem, Text, StatusText } from '@lumen/ui';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useAppOpen } from '@/shell/useAppOpen';
import { EventPot } from './EventPot';
import { eventsApi } from './eventsApi';
import { useEventTexts } from './eventTexts';
import { InviteSheet } from './InviteSheet';
import { leave, openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { nameOf } from './profileName';
import { ReportSheet } from './ReportSheet';

const REFRESH_MS = 10_000;

/**
 * Un evento (SOC-22): cuándo y dónde, quién va, responder a la invitación y el bote común. Solo lo
 * ven quien organiza y a quien se invita.
 */
export default function EventDetail() {
  const { t } = useTranslation();
  const texts = useEventTexts();
  // Un enlace cortado se manda igual: sin nada detrás, la dirección sería la de la lista de eventos.
  const eventId = useLocalSearchParams<{ id?: string }>().id || 'x';
  const load = useCallback(() => eventsApi.get(eventId), [eventId]);
  const { data, failed, missing, reload } = useFocusedResource(load);
  const [event, setEvent] = useState<SocialEvent | null>(null);
  useEffect(() => setEvent(data), [data]);
  // Las respuestas y el bote cambian mientras se mira: se vuelve a pedir cada pocos segundos.
  const watched = [useIsFocused(), useAppOpen()].every(Boolean);
  useEffect(() => {
    if (!watched) return undefined;
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload, watched]);
  const [sheet, setSheet] = useState<'cancel' | 'leave' | 'report' | 'invite' | null>(null);
  const close = () => setSheet(null);
  const reply = useAction(async (answer: (typeof EVENT_ANSWERS)[number]) => {
    setEvent(await eventsApi.reply(eventId, answer));
  });
  const started = !!event && Date.parse(event.startsAt) <= Date.now();
  const open = !!event && !event.cancelled && !started;
  const cancel = async () => {
    await eventsApi.cancel(eventId);
    leave();
  };
  return (
    <Screen
      onRefresh={reload}
      loading={!event && !failed}
      failed={failed && !missing && !event}
      missing={missing && !event}
      header={
        <ScreenHeader title={event?.title ?? t('social.events.one')} leading={<BackButton />} />
      }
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
          <StatusText
            tone={event.cancelled ? undefined : 'inkMuted'}
            message={
              event.cancelled
                ? t('social.events.cancelledText')
                : started
                  ? t('social.events.startedText')
                  : null
            }
          />
          {!event.hosting && open ? (
            <Choice
              title={t('social.events.reply')}
              options={EVENT_ANSWERS}
              value={event.answer}
              label={(answer) => t(`social.events.answer.${answer}`)}
              onChange={(answer) => void reply.run(answer)}
            />
          ) : null}
          <StatusText message={reply.error} />
          <EventPot event={event} open={open} onChanged={setEvent} />
          <ListSection title={t('social.events.guestCount', { count: event.guests.length })}>
            {event.guests.map(({ profile, answer }, i) => (
              <ListItem
                key={profile.accountId}
                leading={<PersonAvatar person={profile} />}
                title={nameOf(profile)}
                onPress={() => openProfile(profile.username)}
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
          {event.hosting && open && event.guests.length < EVENT_GUESTS_MAX ? (
            <Button
              label={t('social.events.invite')}
              variant="secondary"
              onPress={() => setSheet('invite')}
            />
          ) : null}
          {event.hosting ? null : (
            <View>
              <ListItem
                icon="cerrar"
                title={t('social.events.leave')}
                onPress={() => setSheet('leave')}
              />
              <ListItem
                icon="escudo-alerta"
                title={t('social.report.evento')}
                last
                onPress={() => setSheet('report')}
              />
            </View>
          )}
          {event.hosting && open ? (
            <Button
              label={t('social.events.cancel')}
              variant="danger"
              onPress={() => setSheet('cancel')}
            />
          ) : null}
        </>
      ) : null}
      {sheet === 'cancel' ? (
        <ConfirmSheet
          title={t('social.events.cancel')}
          text={t('social.events.cancelText')}
          danger
          cancelLabel={t('social.events.keep')}
          onConfirm={cancel}
          onClose={close}
        />
      ) : null}
      {sheet === 'invite' && event ? (
        <InviteSheet event={event} onInvited={setEvent} onClose={close} />
      ) : null}
      {sheet === 'leave' ? (
        <ConfirmSheet
          title={t('social.events.leave')}
          text={t('social.events.leaveText')}
          danger
          onConfirm={async () => {
            await eventsApi.leave(eventId);
            leave();
          }}
          onClose={close}
        />
      ) : null}
      {sheet === 'report' ? (
        <ReportSheet target={{ kind: 'evento', targetId: eventId }} onClose={close} />
      ) : null}
    </Screen>
  );
}

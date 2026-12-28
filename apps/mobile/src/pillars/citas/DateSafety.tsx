import type { Match, PublicProfile } from '@lumen/contracts';
import {
  Button,
  Chip,
  SecurityAlert,
  ListItem,
  Switch,
  Text,
  TextField,
  space,
  StatusText,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { dayFromToday, useDayLabel } from '@/shell/calendarDay';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import {
  activeDate,
  CHECK_AFTER_MS,
  DATE_FORMAT,
  datePhase,
  lastContact,
  startDate,
  useHasWritten,
  type DatePlan,
} from './datePlan';
import { GoneNotice } from './GoneNotice';
import { nameOf } from './ProfileView';

/** Días que se ofrecen, desde hoy: la seguridad se activa cuando la cita ya está cerca. */
const DAYS = 14;
/** Hasta esta hora se ofrece también ayer: la cita de anoche puede seguir. */
const LATE_HOUR = 6;
const TIME = /^([01]?\d|2[0-3])[:.,h ]?([0-5]\d)$/;

/** Día elegido y hora escrita («21:00», «21.00» o «2100»), en hora local; null si no es una hora. */
const startOf = (day: string, time: string) => {
  const [, hours, minutes] = TIME.exec(time.trim()) ?? [];
  return hours && minutes ? new Date(`${day}T${hours.padStart(2, '0')}:${minutes}:00`) : null;
};

const contactName = (p: Pick<PublicProfile, 'displayName' | 'username'>) =>
  p.displayName ?? p.username;

function Form({
  runtime,
  match,
  current,
  trusted,
}: {
  runtime: MessagingRuntime;
  match: Match;
  /** La cita que ya está avisada, si hay una. */
  current: DatePlan | null;
  /** A quién se avisó la última vez. */
  trusted: PublicProfile | null;
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const when = useFormatDate(DATE_FORMAT);
  const [place, setPlace] = useState('');
  const [day, setDay] = useState(() => dayFromToday(0));
  const [time, setTime] = useState('');
  const [contact, setContact] = useState(trusted);
  const [check, setCheck] = useState(true);
  const [first] = useState(() => (new Date().getHours() < LATE_HOUR ? -1 : 0));
  const written = useHasWritten(contact?.accountId);
  const { profile } = match;
  const name = nameOf(profile);
  const startsAt = startOf(day, time);
  const checkAt = startsAt ? new Date(startsAt.getTime() + CHECK_AFTER_MS) : null;
  // Con la cita ya empezada aún se puede activar, mientras quede por delante la pregunta.
  const past = checkAt !== null && checkAt.getTime() <= Date.now();
  // Mientras se escribe no se corrige: solo cuando ya hay tantas cifras como en una hora.
  const wrong = !startsAt && time.replace(/\D/g, '').length >= 4;
  const activate = useAction(async () => {
    if (!contact || !startsAt || !checkAt) return;
    const start = startsAt.toISOString();
    const other = await activeDate();
    const who = t('citas.dateWho', { name: contactName(profile), username: profile.username });
    await startDate(
      runtime,
      {
        matchId: profile.accountId,
        matchName: name,
        matchWho: who,
        contactId: contact.accountId,
        contactName: contactName(contact),
        place: place.trim(),
        startsAt: start,
        checkAt: check ? checkAt.toISOString() : null,
      },
      {
        share: t('citas.dateShareMessage', { name: who, place: place.trim(), when: when(start) }),
        check: t('citas.dateCheckNotice'),
      },
      contact,
    );
    // Solo cabe una, y la nueva ya está puesta: quien esperaba noticias de la otra se entera de que no
    // hace falta. Si no sale ahora, queda pendiente en su chat. De una que ya pasó no hay nada que decir.
    if (other && datePhase(other) !== 'over')
      await runtime
        .sendText(
          other.contactId,
          'social',
          t('citas.dateCancelMessage', { name: other.matchName }),
        )
        .catch(() => undefined);
    router.replace('/citas/cita-en-curso');
  });
  const ready = !!contact && !!startsAt && !past && !!place.trim();
  return (
    <Screen
      header={<ScreenHeader title={t('citas.dateSafety')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={activate.error} />
          {ready ? null : (
            <Text variant="bodySm" tone="inkMuted">
              {t('citas.dateMissing')}
            </Text>
          )}
          <Button
            label={t('citas.activate')}
            block
            loading={activate.busy}
            onPress={ready ? () => void activate.run() : undefined}
          />
        </View>
      }
    >
      {current && datePhase(current) !== 'over' ? (
        <SecurityAlert
          title={t('citas.dateReplaces', { name: current.matchName })}
          text={t('citas.dateReplacesText', { contact: current.contactName })}
        />
      ) : null}
      <ListSection title={t('citas.yourDate')}>
        <ListItem
          leading={<CitasAvatar profile={profile} name={name} />}
          title={t('citas.nameAge', { name, age: profile.age })}
          subtitle={profile.verified ? t('kyc.verified') : undefined}
          last
        />
      </ListSection>
      <TextField
        label={t('citas.datePlace')}
        value={place}
        onChangeText={setPlace}
        maxLength={120}
      />
      <ListSection radiogroup title={t('citas.dateDay')}>
        <HorizontalRow>
          {Array.from({ length: DAYS }, (_, i) => dayFromToday(first + i)).map((d) => (
            <Chip key={d} label={dayLabel(d)} selected={d === day} onPress={() => setDay(d)} />
          ))}
        </HorizontalRow>
      </ListSection>
      <TextField
        label={t('citas.dateTime')}
        help={t('citas.dateTimeHelp')}
        error={wrong ? t('citas.dateTimeWrong') : past ? t('citas.datePast') : undefined}
        value={time}
        onChangeText={setTime}
        maxLength={5}
        keyboardType="numbers-and-punctuation"
      />
      <ListSection title={t('citas.dateTell')}>
        {contact ? (
          <ListItem
            title={contactName(contact)}
            subtitle={t('citas.trustedContact')}
            last
            onPress={() => setContact(null)}
          />
        ) : (
          <View style={{ gap: space[4] }}>
            <PeopleSearch onChoose={setContact} exclude={[profile.accountId]} />
          </View>
        )}
      </ListSection>
      {contact && !written ? (
        <SecurityAlert
          title={t('citas.contactSilent', { contact: contactName(contact) })}
          text={t('citas.contactSilentText')}
        />
      ) : null}
      <Switch
        label={
          checkAt
            ? t('citas.dateCheckAt', { time: when(checkAt.toISOString()) })
            : t('citas.dateCheck')
        }
        description={t('citas.dateCheckHint')}
        value={check}
        onChange={setCheck}
        last
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('citas.dateSecret', { name })}
      </Text>
    </Screen>
  );
}

/**
 * Seguridad en la cita (m-cit-compartir-cita, CIT-23): con quién, dónde y cuándo, por el chat cifrado
 * a un contacto de confianza, y una pregunta a la hora elegida. La otra persona no se entera.
 */
export default function DateSafety() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const runtime = useMessaging((s) => s.runtime);
  const load = useCallback(async () => {
    const [match, current, contact] = await Promise.all([
      citasApi.match(id),
      activeDate(),
      lastContact(),
    ]);
    // La última vez pudo ser justo la persona con quien se queda ahora.
    return { match, current, trusted: contact?.accountId === id ? null : contact };
  }, [id]);
  const { data, failed, missing, reload } = useFocusedResource(load);
  if (!runtime) return <MessagingFallback title={t('citas.dateSafety')} />;
  if (data && !missing) return <Form runtime={runtime} {...data} />;
  return (
    <Screen
      failed={failed && !missing}
      loading={!data && !failed && !missing}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.dateSafety')} leading={<BackButton />} />}
    >
      {missing ? <GoneNotice title={t('citas.matchGone')} /> : null}
    </Screen>
  );
}

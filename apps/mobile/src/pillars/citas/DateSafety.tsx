import type { PublicProfile } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Switch, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import type { MessagingRuntime } from '@/messaging/runtime';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import { CHECK_AFTER_MS, startDate } from './datePlan';
import { nameOf } from './ProfileView';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** Fecha y hora escritas, en hora local; null si no son válidas. */
const startOf = (day: string, time: string) => {
  if (!DAY.test(day) || !TIME.test(time)) return null;
  const date = new Date(`${day}T${time}:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const contactName = (p: PublicProfile) => p.displayName ?? p.username;

function Form({ runtime, matchId }: { runtime: MessagingRuntime; matchId: string }) {
  const { t } = useTranslation();
  const when = useFormatDate({
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const hour = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  const { data, failed, reload } = useFocusedResource(citasApi.matches);
  const [place, setPlace] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [contact, setContact] = useState<PublicProfile | null>(null);
  const [check, setCheck] = useState(true);
  const match = data?.matches.find((m) => m.profile.accountId === matchId);
  const startsAt = startOf(day, time);
  const checkAt = startsAt ? new Date(startsAt.getTime() + CHECK_AFTER_MS) : null;
  const activate = useAction(async () => {
    if (!match || !contact || !startsAt) return;
    const name = nameOf(match.profile);
    await startDate(
      runtime,
      {
        matchId,
        matchName: name,
        contactId: contact.accountId,
        contactName: contactName(contact),
        place: place.trim(),
        startsAt: startsAt.toISOString(),
        checkAt: check && checkAt ? checkAt.toISOString() : null,
      },
      {
        share: t('citas.dateShareMessage', {
          name,
          place: place.trim(),
          when: when(startsAt.toISOString()),
        }),
        check: t('citas.dateCheckNotice'),
      },
    );
    router.replace('/citas/cita-en-curso');
  });
  if (!data) return failed ? <LoadError onRetry={reload} /> : <Loading />;
  if (!match) return <EmptyState icon="citas" title={t('citas.matchGone')} />;
  const name = nameOf(match.profile);
  const ready = !!contact && !!startsAt && !!place.trim();
  return (
    <View style={{ gap: space[6] }}>
      <ListSection title={t('citas.yourDate')}>
        <ListItem
          leading={<CitasAvatar profile={match.profile} name={name} />}
          title={t('citas.nameAge', { name, age: match.profile.age })}
          subtitle={match.profile.verified ? t('kyc.verified') : undefined}
          last
        />
      </ListSection>
      <TextField
        label={t('citas.datePlace')}
        value={place}
        onChangeText={setPlace}
        maxLength={120}
      />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('citas.dateDay')}
            placeholder="2027-01-08"
            value={day}
            onChangeText={setDay}
            maxLength={10}
            keyboardType="numbers-and-punctuation"
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('citas.dateTime')}
            placeholder="21:00"
            value={time}
            onChangeText={setTime}
            maxLength={5}
            keyboardType="numbers-and-punctuation"
          />
        </View>
      </View>
      <ListSection title={t('citas.dateTell')}>
        {contact ? (
          <ListItem
            title={contactName(contact)}
            subtitle={t('citas.trustedContact')}
            last
            onPress={() => setContact(null)}
          />
        ) : (
          <PeopleSearch onChoose={setContact} exclude={[matchId]} />
        )}
      </ListSection>
      <Switch
        label={
          checkAt
            ? t('citas.dateCheckAt', { time: hour(checkAt.toISOString()) })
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
      {activate.error ? <Text tone="danger">{activate.error}</Text> : null}
      <Button
        label={t('citas.activate')}
        block
        loading={activate.busy}
        onPress={ready ? () => void activate.run() : undefined}
      />
    </View>
  );
}

/**
 * Seguridad en la cita (m-cit-compartir-cita, CIT-23): con quién, dónde y cuándo, por el chat cifrado
 * a un contacto de confianza, y una pregunta a la hora elegida. La otra persona no se entera.
 */
export default function DateSafety() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen header={<ScreenHeader title={t('citas.dateSafety')} leading={<BackButton />} />}>
      <MessagingGate>{(runtime) => <Form runtime={runtime} matchId={id} />}</MessagingGate>
    </Screen>
  );
}

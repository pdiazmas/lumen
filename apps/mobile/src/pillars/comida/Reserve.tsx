import {
  OCCASIONS,
  PARTY_MAX,
  RESERVATION_NOTES_MAX,
  ReservationUpdateSchema,
  type Occasion,
  type Reservation,
} from '@lumen/contracts';
import { Button, Chip, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { LoadError } from '@/shell/LoadError';
import { BackButton } from '@/shell/BackButton';
import { haptic } from '@/shell/haptics';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { dayFromToday, useDayLabel } from './texts';

/** Días que se ofrecen de un vistazo; el servidor admite más. */
const DAYS_SHOWN = 14;
/** Los que caben en la fila sin deslizar. */
const DAYS_IN_VIEW = 3;
const DAYS = Array.from({ length: DAYS_SHOWN }, (_, i) => i);
const PARTIES = Array.from({ length: PARTY_MAX }, (_, i) => i + 1);

/** Lo que ya viene elegido: una reserva que se cambia o una hora que se esperaba (COM-31). */
type Preset = Pick<Reservation, 'date' | 'time' | 'partySize'>;

function ReserveForm({
  restaurantId,
  current,
  preset = current,
}: {
  restaurantId: string;
  current?: Reservation;
  preset?: Preset;
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const [party, setParty] = useState(preset?.partySize ?? 2);
  const [date, setDate] = useState(preset?.date ?? dayFromToday(0));
  const [time, setTime] = useState<string | null>(preset?.time ?? null);
  const [occasion, setOccasion] = useState<Occasion>(current?.occasion ?? 'ninguna');
  const [notes, setNotes] = useState(current?.notes ?? '');
  const { data, failed, reload } = useResource(
    useCallback(
      () => comidaApi.availability(restaurantId, date, party),
      [restaurantId, date, party],
    ),
  );
  // La hora elegida solo vale si sigue libre con este día y estos comensales (la mía siempre).
  const free = (slot: { time: string; free: boolean }) =>
    slot.free || (current?.date === date && current.time === slot.time);
  const chosen = data?.slots.some((slot) => slot.time === time && free(slot)) ? time : null;
  const save = useAction(async () => {
    if (!chosen) return;
    const body = { date, time: chosen, partySize: party, occasion, notes };
    if (current) await comidaApi.changeReservation(current.id, body);
    else await comidaApi.reserve({ restaurantId, ...body });
    haptic.success();
    router.dismissTo('/comida/reservas');
  });
  // Las horas llenas se pueden esperar (COM-31); al cambiar de día o de comensales se empieza de cero.
  const full = data?.slots.filter((slot) => !free(slot)) ?? [];
  const [joined, setJoined] = useState<string[]>([]);
  const waitKey = (slot: string) => `${date}|${party}|${slot}`;
  const waiting = full.map((slot) => slot.time).filter((slot) => joined.includes(waitKey(slot)));
  const wait = useAction(async (slot: string) => {
    await comidaApi.joinWaitlist({ restaurantId, date, time: slot, partySize: party });
    setJoined((keys) => [...keys, waitKey(slot)]);
    haptic.success();
  });
  // El día que ya viene elegido va delante si no se vería sin deslizar (o cae fuera de los ofrecidos).
  const days = DAYS.map((offset) => dayFromToday(offset));
  const hidden = preset && !days.slice(0, DAYS_IN_VIEW).includes(preset.date);
  const shown = hidden ? [preset.date, ...days.filter((day) => day !== preset.date)] : days;
  return (
    <Screen
      header={
        <ScreenHeader
          title={t(current ? 'comida.changeReservation' : 'comida.reserveTable')}
          leading={<BackButton />}
        />
      }
      footer={
        <Button
          label={t(
            chosen ? (current ? 'comida.saveReservation' : 'comida.reserve') : 'comida.pickTime',
          )}
          variant="primary"
          block
          loading={save.busy}
          onPress={chosen ? () => void save.run() : undefined}
        />
      }
    >
      {data?.discountPercent ? (
        <SecurityAlert
          tone="success"
          icon="confirmar"
          title={t('comida.bookingDiscount', { percent: data.discountPercent })}
          text={t('comida.bookingDiscountText')}
        />
      ) : null}
      <View style={{ gap: space[3] }}>
        <SectionTitle>{t('comida.party')}</SectionTitle>
        <HorizontalRow>
          {PARTIES.map((size) => (
            <Chip
              key={size}
              label={String(size)}
              accessibilityLabel={t('comida.people', { count: size })}
              selected={party === size}
              onPress={() => setParty(size)}
            />
          ))}
        </HorizontalRow>
      </View>
      <View style={{ gap: space[3] }}>
        <SectionTitle>{t('comida.day')}</SectionTitle>
        <HorizontalRow>
          {shown.map((day) => (
            <Chip
              key={day}
              label={dayLabel(day)}
              selected={date === day}
              onPress={() => setDate(day)}
            />
          ))}
        </HorizontalRow>
      </View>
      <View style={{ gap: space[3] }}>
        <SectionTitle>{t('comida.time')}</SectionTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {data?.slots.filter(free).map((slot) => (
            // Todas las horas con el mismo ancho: la rejilla queda en columnas.
            <View key={slot.time} style={{ minWidth: SLOT_WIDTH }}>
              <Chip
                label={slot.time}
                selected={chosen === slot.time}
                onPress={() => setTime(slot.time)}
              />
            </View>
          ))}
        </View>
        {data && !data.slots.some(free) ? (
          <Text tone="inkMuted">{t('comida.noTables')}</Text>
        ) : null}
        {full.length ? (
          <View style={{ gap: space[2] }}>
            <Text variant="bodySm" tone="inkMuted">
              {t('comida.waitlist.offer')}
            </Text>
            <HorizontalRow>
              {full.map((slot) => (
                <Chip
                  key={slot.time}
                  label={slot.time}
                  accessibilityLabel={t('comida.waitlist.joinAt', { time: slot.time })}
                  selected={waiting.includes(slot.time)}
                  onPress={() => void wait.run(slot.time)}
                />
              ))}
            </HorizontalRow>
            {waiting.length ? <Text variant="bodySm">{t('comida.waitlist.joined')}</Text> : null}
            {wait.error ? <Text tone="danger">{wait.error}</Text> : null}
          </View>
        ) : null}
        {failed ? <LoadError onRetry={reload} /> : null}
      </View>
      <View style={{ gap: space[3] }}>
        <SectionTitle>{t('comida.occasion.title')}</SectionTitle>
        <HorizontalRow>
          {OCCASIONS.map((item) => (
            <Chip
              key={item}
              label={t(`comida.occasion.${item}`)}
              selected={occasion === item}
              onPress={() => setOccasion(item)}
            />
          ))}
        </HorizontalRow>
      </View>
      <TextField
        label={t('comida.reservationNotes')}
        help={t('comida.reservationNotesHelp')}
        value={notes}
        onChangeText={setNotes}
        maxLength={RESERVATION_NOTES_MAX}
        multiline
      />
      {save.error ? <Text tone="danger">{save.error}</Text> : null}
    </Screen>
  );
}

/**
 * Reservar mesa o cambiar una reserva (COM-18, 31, 32): comensales, día, hora libre, ocasión y notas
 * para el restaurante. Gratis y confirmada al momento.
 */
const SLOT_WIDTH = 100;

export default function Reserve() {
  const { t } = useTranslation();
  const { id, reserva, dia, hora, personas } = useLocalSearchParams<{
    id: string;
    reserva?: string;
    dia?: string;
    hora?: string;
    personas?: string;
  }>();
  const mine = useResource(
    useCallback(async () => (reserva ? comidaApi.reservations() : null), [reserva]),
  );
  if (!reserva) {
    const preset = ReservationUpdateSchema.pick({
      date: true,
      time: true,
      partySize: true,
    }).safeParse({
      date: dia,
      time: hora,
      partySize: Number(personas),
    });
    return <ReserveForm restaurantId={id} preset={preset.success ? preset.data : undefined} />;
  }
  const current = mine.data?.reservations.find((item) => item.id === reserva);
  if (current) return <ReserveForm restaurantId={id} current={current} />;
  return (
    <Screen
      onRefresh={mine.reload}
      failed={mine.failed}
      loading={!mine.failed}
      // Con las reservas delante y sin esa, es que ya no está.
      missing={!!mine.data}
      header={<ScreenHeader title={t('comida.changeReservation')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}

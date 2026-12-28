import {
  OCCASIONS,
  PARTY_MAX,
  PARTY_VERIFIED_FROM,
  RESERVATION_NOTES_MAX,
  ReservationUpdateSchema,
  WAITLIST_MAX,
  type Occasion,
  type Reservation,
} from '@lumen/contracts';
import { Button, Chip, SecurityAlert, StatusText, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useResourceFor } from '@/api/useResourceFor';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { BackButton } from '@/shell/BackButton';
import { haptic } from '@/shell/haptics';
import { Choice } from '@/shell/Choice';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { comidaApi } from './api';
import { dayFromToday, useDayLabel } from './texts';

/** Días que se ofrecen de un vistazo; el servidor admite más. */
const DAYS_SHOWN = 14;
/** Los que caben en la fila sin deslizar. */
const DAYS_IN_VIEW = 3;
const DAYS = Array.from({ length: DAYS_SHOWN }, (_, i) => i);
const PARTIES = Array.from({ length: PARTY_MAX }, (_, i) => i + 1);

const RESERVE_ERRORS = {
  CONFLICT: 'comida.reservationRefused',
  FORBIDDEN: 'comida.bigTable',
  LIMIT_REACHED: 'comida.tablesDropped',
};
const CHANGE_ERRORS = {
  CONFLICT: 'comida.reservationNotMoved',
  FORBIDDEN: 'comida.bigTable',
  LIMIT_REACHED: 'comida.tablesDropped',
};

/** Lo que ya viene elegido: una reserva que se cambia o una hora que se esperaba (COM-31). */
type Preset = Partial<Pick<Reservation, 'date' | 'time' | 'partySize'>>;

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
  /** Se queda al cambiar de día, mientras llegan las horas. */
  const [venue, setVenue] = useState(current?.restaurantName);
  // Las horas de otro día o de otros comensales no valen: pueden estar llenas.
  const { data, failed, missing, reload } = useResourceFor(
    useCallback(async () => {
      const found = await comidaApi.availability(restaurantId, date, party, current?.id);
      setVenue(found.restaurantName);
      return found;
    }, [restaurantId, date, party, current?.id]),
  );
  const { data: waitlist, reload: reloadWaitlist } = useResource(comidaApi.waitlist);
  // La hora elegida solo vale si sigue libre con este día y estos comensales (la mía, si no somos más).
  const kept = current?.date === date && party <= current.partySize ? current.time : null;
  const free = (slot: { time: string; free: boolean }) => slot.free || slot.time === kept;
  // Venir menos o cambiar la nota se puede hasta el final, aunque esa hora ya no se dé (R7A-02).
  const offered = data?.slots ?? [];
  const slots =
    data && kept && !offered.some((slot) => slot.time === kept)
      ? [{ time: kept, free: true }, ...offered]
      : offered;
  const chosen = slots.some((slot) => slot.time === time && free(slot)) ? time : null;
  // Una mesa grande vacía le cuesta la noche al local: se pide saber quién la reserva (COM-18).
  const verified = useSession((s) => s.account?.verified);
  const unknown =
    !verified && party >= PARTY_VERIFIED_FROM && !(current && party <= current.partySize);
  const save = useAction(
    async () => {
      if (!chosen) return;
      const body = { date, time: chosen, partySize: party, occasion, notes };
      try {
        await (current
          ? comidaApi.changeReservation(current.id, body)
          : comidaApi.reserve({ restaurantId, ...body }));
      } catch (error) {
        // Se la acaban de llevar: que deje de ofrecerse y salga entre las que se pueden esperar.
        if (error instanceof ApiError && error.code === 'SLOT_FULL') await reload();
        throw error;
      }
      haptic.success();
      router.dismissTo('/comida/reservas');
    },
    current ? CHANGE_ERRORS : RESERVE_ERRORS,
  );
  /** Más gente que plazas: no cabe ningún día ni aunque se libere una mesa. */
  const seats = data?.seats !== undefined && party > data.seats ? data.seats : null;
  // Las horas llenas se pueden esperar (COM-31); se marcan las que ya se esperan.
  const full = seats === null ? slots.filter((slot) => !free(slot)) : [];
  const waitingFor = (slot: string) =>
    waitlist?.entries.some(
      (entry) =>
        entry.restaurantId === restaurantId &&
        entry.date === date &&
        entry.time === slot &&
        entry.partySize === party,
    ) ?? false;
  const waiting = full.some((slot) => waitingFor(slot.time));
  const wait = useAction(async (slot: string) => {
    try {
      await comidaApi.joinWaitlist({ restaurantId, date, time: slot, partySize: party });
    } catch (error) {
      // Acaba de quedar libre: ya se puede reservar.
      if (error instanceof ApiError && error.code === 'CONFLICT') return void (await reload());
      throw error;
    }
    await reloadWaitlist();
    haptic.success();
  });
  // El día que ya viene elegido va delante si no se vería sin deslizar (o cae fuera de los ofrecidos).
  const days = DAYS.map((offset) => dayFromToday(offset));
  const first = preset?.date;
  const hidden = first && !days.slice(0, DAYS_IN_VIEW).includes(first);
  const shown = hidden ? [first, ...days.filter((day) => day !== first)] : days;
  return (
    <Screen
      missing={missing}
      header={
        <ScreenHeader
          title={t(current ? 'comida.changeReservation' : 'comida.reserveTable')}
          leading={<BackButton />}
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={save.error} />
          {unknown ? (
            <Button
              label={t('kyc.verify')}
              block
              onPress={() =>
                router.push({
                  pathname: '/verificacion',
                  params: { volver: `/comida/reservar/${restaurantId}` },
                })
              }
            />
          ) : (
            <Button
              label={t(
                chosen
                  ? current
                    ? 'comida.saveReservation'
                    : 'comida.reserve'
                  : 'comida.pickTime',
              )}
              variant="primary"
              block
              loading={save.busy}
              onPress={chosen ? () => void save.run() : undefined}
            />
          )}
        </View>
      }
    >
      {venue ? (
        <Text variant="titleLg" accessibilityRole="header">
          {venue}
        </Text>
      ) : null}
      {data && current && current.discountPercent > data.discountPercent ? (
        <SecurityAlert
          tone="info"
          title={t('comida.discountMoved')}
          text={t('comida.discountMovedText', {
            before: current.discountPercent,
            after: data.discountPercent,
          })}
        />
      ) : data?.discountPercent ? (
        <SecurityAlert
          tone="success"
          icon="confirmar"
          title={t('comida.bookingDiscount', { percent: data.discountPercent })}
          text={t('comida.bookingDiscountText')}
        />
      ) : null}
      <Choice
        title={t('comida.party')}
        options={PARTIES}
        value={party}
        label={String}
        spoken={(size) => t('comida.people', { count: size })}
        wrap
        onChange={setParty}
      />
      {unknown ? (
        <SecurityAlert
          tone="info"
          title={t('comida.bigTableTitle')}
          text={t('comida.bigTableText', { count: PARTY_VERIFIED_FROM })}
        />
      ) : null}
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
          {slots.filter(free).map((slot) => (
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
        {data && !slots.some(free) ? (
          <Text tone="inkMuted">
            {seats === null ? t('comida.noTables') : t('comida.tooMany', { count: seats })}
          </Text>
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
                  selected={waitingFor(slot.time)}
                  disabled={wait.busy}
                  onPress={() => void wait.run(slot.time)}
                />
              ))}
            </HorizontalRow>
            <StatusText
              variant="bodySm"
              tone="ink"
              message={waiting ? t('comida.waitlist.joined') : null}
            />
            <StatusText
              message={
                wait.errorCode === 'RESERVATIONS_LIMIT'
                  ? t('comida.waitlist.limit', { count: WAITLIST_MAX })
                  : wait.error
              }
            />
          </View>
        ) : null}
        {data ? null : failed ? <LoadError onRetry={reload} /> : <Loading />}
      </View>
      <Choice
        title={t('comida.occasion.title')}
        options={OCCASIONS}
        value={occasion}
        label={(item) => t(`comida.occasion.${item}`)}
        wrap
        onChange={setOccasion}
      />
      <TextField
        label={t('comida.reservationNotes')}
        help={t('comida.reservationNotesHelp')}
        value={notes}
        onChangeText={setNotes}
        maxLength={RESERVATION_NOTES_MAX}
        multiline
      />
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
    // Cada dato vale por su cuenta: «Reservar otra vez» solo trae los comensales.
    const { date, time, partySize } = ReservationUpdateSchema.shape;
    const preset = {
      date: date.safeParse(dia).data,
      time: time.safeParse(hora).data,
      partySize: partySize.safeParse(Number(personas)).data,
    };
    return <ReserveForm restaurantId={id} preset={preset} />;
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

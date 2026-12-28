import type { Reservation, WaitlistEntry } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, StatusText, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { unlessGone } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { useDayLabel } from './texts';

/** «Mañana, 21:00». */
function useWhen() {
  const dayLabel = useDayLabel();
  return ({ date, time }: Pick<Reservation, 'date' | 'time'>) => `${dayLabel(date)}, ${time}`;
}

function ReservationCard({
  reservation,
  onCancel,
}: {
  reservation: Reservation;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const upcoming = reservation.status === 'confirmada';
  const when = useWhen();
  // Dos reservas en el mismo sitio se distinguen por su día y su hora.
  const place = { name: reservation.restaurantName, when: when(reservation) };
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={reservation.restaurantName}
          subtitle={`${dayLabel(reservation.date)} · ${reservation.time} · ${t('comida.people', { count: reservation.partySize })}`}
          trailing={
            <Badge
              label={t(`comida.reservation.${reservation.status}`)}
              tone={upcoming ? 'success' : 'neutral'}
            />
          }
        />
        <Text variant="bodySm" tone="inkMuted">
          {reservation.address}
        </Text>
        {reservation.byVenue ? <Text>{t('comida.cancelledByVenue')}</Text> : null}
        {reservation.noShow ? <Text>{t('comida.noShow')}</Text> : null}
        {upcoming && reservation.discountPercent ? (
          <Text variant="bodySm">
            {t('comida.discountAtTable', { percent: reservation.discountPercent })}
          </Text>
        ) : null}
        {reservation.occasion === 'ninguna' ? null : (
          <Text variant="bodySm" tone="inkMuted">
            {t(`comida.occasion.${reservation.occasion}`)}
          </Text>
        )}
        {reservation.notes ? (
          <Text variant="bodySm" tone="inkMuted">
            {reservation.notes}
          </Text>
        ) : null}
        {upcoming ? (
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <Button
              label={t('comida.change')}
              variant="secondary"
              small
              accessibilityLabel={t('comida.changeAt', place)}
              onPress={() =>
                router.push({
                  pathname: '/comida/reservar/[id]',
                  params: { id: reservation.restaurantId, reserva: reservation.id },
                })
              }
            />
            <Button
              label={t('common.cancel')}
              variant="ghost"
              small
              accessibilityLabel={t('comida.cancelAt', place)}
              onPress={onCancel}
            />
          </View>
        ) : (
          <Button
            label={t('comida.reserveAgain')}
            variant="secondary"
            small
            accessibilityLabel={t(
              // En la que se canceló no se estuvo.
              reservation.status === 'cancelada'
                ? 'comida.reserveAgainIn'
                : 'comida.reserveAgainAt',
              place,
            )}
            onPress={() =>
              router.push({
                pathname: '/comida/reservar/[id]',
                params: { id: reservation.restaurantId, personas: String(reservation.partySize) },
              })
            }
          />
        )}
      </View>
    </Card>
  );
}

/** Una hora llena que se está esperando: avisa cuando queda sitio y lleva a reservar. */
function WaitingCard({ entry, onLeft }: { entry: WaitlistEntry; onLeft: () => Promise<void> }) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const when = useWhen();
  // Dos esperas en el mismo sitio se distinguen por su día y su hora.
  const place = { name: entry.restaurantName, when: when(entry) };
  const leave = useAction(async () => {
    await unlessGone(comidaApi.leaveWaitlist(entry.id));
    await onLeft();
  });
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <CardHeading
          title={entry.restaurantName}
          subtitle={`${dayLabel(entry.date)} · ${entry.time} · ${t('comida.people', { count: entry.partySize })}`}
          trailing={
            <Badge
              label={t(entry.free ? 'comida.waitlist.free' : 'comida.waitlist.waiting')}
              tone={entry.free ? 'success' : 'neutral'}
            />
          }
        />
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {entry.free ? (
            <Button
              label={t('comida.reserve')}
              variant="secondary"
              small
              accessibilityLabel={t('comida.waitlist.reserveAt', place)}
              onPress={() =>
                router.push({
                  pathname: '/comida/reservar/[id]',
                  params: {
                    id: entry.restaurantId,
                    dia: entry.date,
                    hora: entry.time,
                    personas: String(entry.partySize),
                  },
                })
              }
            />
          ) : null}
          <Button
            label={t('comida.waitlist.leave')}
            variant="ghost"
            small
            accessibilityLabel={t('comida.waitlist.leaveAt', place)}
            loading={leave.busy}
            onPress={() => void leave.run()}
          />
        </View>
        <StatusText message={leave.error} />
      </View>
    </Card>
  );
}

/** Mis reservas de mesa (COM-31): las que vienen, con cambiar y cancelar, y las anteriores. */
export default function Reservations() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(
    useCallback(async () => {
      const [booked, waiting] = await Promise.all([comidaApi.reservations(), comidaApi.waitlist()]);
      return { ...booked, ...waiting };
    }, []),
  );
  const waiting = data?.entries ?? [];
  const when = useWhen();
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const all = data?.reservations ?? [];
  // El servidor ya las manda en orden: las que vienen, de la más cercana a la más lejana.
  const upcoming = all.filter((item) => item.status === 'confirmada');
  const past = all.filter((item) => item.status !== 'confirmada');
  const cards = (list: Reservation[]) => (
    <View style={{ gap: space[3] }}>
      {list.map((item) => (
        <ReservationCard key={item.id} reservation={item} onCancel={() => setCancelling(item)} />
      ))}
    </View>
  );
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.reservations')} leading={<BackButton />} />}
    >
      {upcoming.length ? (
        <ListSection title={t('comida.upcoming')}>{cards(upcoming)}</ListSection>
      ) : null}
      {waiting.length ? (
        <ListSection title={t('comida.waitlist.title')}>
          <View style={{ gap: space[3] }}>
            {waiting.map((entry) => (
              <WaitingCard key={entry.id} entry={entry} onLeft={reload} />
            ))}
          </View>
        </ListSection>
      ) : null}
      {past.length ? (
        <ListSection title={t('comida.pastReservations')}>{cards(past)}</ListSection>
      ) : null}
      {data && !all.length && !waiting.length ? (
        <EmptyState
          icon="calendario"
          title={t('comida.noReservations')}
          text={t('comida.noReservationsText')}
        />
      ) : null}
      {cancelling ? (
        <ConfirmSheet
          title={t('comida.cancelReservation')}
          text={t('comida.cancelReservationText', {
            name: cancelling.restaurantName,
            when: when(cancelling),
          })}
          cancelLabel={t('comida.keepReservation')}
          onConfirm={async () => {
            await comidaApi.cancelReservation(cancelling.id);
            setCancelling(null);
            await reload();
          }}
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </Screen>
  );
}

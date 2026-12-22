import type { Reservation } from '@lumen/contracts';
import { Badge, Button, Card, EmptyState, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { useDayLabel } from './texts';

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
        {reservation.discountPercent ? (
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
              accessibilityLabel={t('comida.changeAt', { name: reservation.restaurantName })}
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
              accessibilityLabel={t('comida.cancelAt', { name: reservation.restaurantName })}
              onPress={onCancel}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** Mis reservas de mesa (COM-31): las que vienen, con cambiar y cancelar, y las anteriores. */
export default function Reservations() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(comidaApi.reservations);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const all = data?.reservations ?? [];
  // Las que vienen, de la más cercana a la más lejana.
  const upcoming = all.filter((item) => item.status === 'confirmada').reverse();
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
      header={<ScreenHeader title={t('comida.reservations')} leading={<BackButton />} />}
    >
      {upcoming.length ? (
        <ListSection title={t('comida.upcoming')}>{cards(upcoming)}</ListSection>
      ) : null}
      {past.length ? <ListSection title={t('comida.past')}>{cards(past)}</ListSection> : null}
      {data && !all.length ? (
        <EmptyState
          icon="calendario"
          title={t('comida.noReservations')}
          text={t('comida.noReservationsText')}
        />
      ) : null}
      {cancelling ? (
        <ConfirmSheet
          title={t('comida.cancelReservation')}
          text={t('comida.cancelReservationText', { name: cancelling.restaurantName })}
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

import type { TableBooking } from '@lumen/contracts';
import { Badge, Button, Card, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { comidaApi } from './api';
import { useDayLabel } from './texts';

/** Las reservas de cada día, en el orden en que llegan (ya vienen por día y hora). */
function byDay(bookings: TableBooking[]) {
  const days = new Map<string, TableBooking[]>();
  for (const booking of bookings) {
    days.set(booking.date, [...(days.get(booking.date) ?? []), booking]);
  }
  return [...days];
}

/**
 * Las mesas que vienen, por días y con cuánta gente se espera (COM-28). La nota va entera: ahí se
 * escriben las alergias. El restaurante puede cancelar una y quien reservó recibe un aviso.
 */
export function TableBookings({
  bookings,
  onChanged,
}: {
  bookings: TableBooking[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const [cancelling, setCancelling] = useState<TableBooking | null>(null);
  const when = (booking: TableBooking) => `${dayLabel(booking.date)}, ${booking.time}`;
  return (
    <>
      {byDay(bookings).map(([day, tables]) => (
        <ListSection
          key={day}
          title={t('comida.owner.tablesOn', {
            day: dayLabel(day),
            count: tables.reduce((sum, table) => sum + table.partySize, 0),
          })}
        >
          <View style={{ gap: space[3] }}>
            {tables.map((booking) => (
              <Card key={booking.id}>
                <CardHeading
                  title={`${booking.time} · ${t('comida.people', { count: booking.partySize })}`}
                  subtitle={dayLabel(day)}
                  trailing={
                    booking.discountPercent ? (
                      <Badge label={`−${booking.discountPercent} %`} tone="success" />
                    ) : null
                  }
                />
                {booking.occasion === 'ninguna' ? null : (
                  <Text variant="bodySm">{t(`comida.occasion.${booking.occasion}`)}</Text>
                )}
                {booking.notes ? <Text>{booking.notes}</Text> : null}
                <View style={{ alignItems: 'flex-start' }}>
                  <Button
                    label={t('comida.cancelReservation')}
                    variant="ghost"
                    small
                    accessibilityLabel={t('comida.owner.cancelTableLabel', { when: when(booking) })}
                    onPress={() => setCancelling(booking)}
                  />
                </View>
              </Card>
            ))}
          </View>
        </ListSection>
      ))}
      {cancelling ? (
        <ConfirmSheet
          title={t('comida.cancelReservation')}
          text={t('comida.owner.cancelTableText', {
            when: when(cancelling),
            people: t('comida.people', { count: cancelling.partySize }),
          })}
          cancelLabel={t('comida.keepReservation')}
          onConfirm={async () => {
            await comidaApi.cancelBooking(cancelling.id);
            setCancelling(null);
            await onChanged();
          }}
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </>
  );
}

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

/** Días con mesas que se ven sin pedir más: los que hay que preparar. */
const DAYS_SHOWN = 2;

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
  const [all, setAll] = useState(false);
  const days = byDay(bookings);
  const when = (booking: TableBooking) => `${dayLabel(booking.date)}, ${booking.time}`;
  return (
    <>
      {(all ? days : days.slice(0, DAYS_SHOWN)).map(([day, tables]) => (
        <ListSection
          key={day}
          title={t('comida.owner.tablesOn', {
            day: dayLabel(day),
            count: tables.reduce((sum, table) => sum + (table.started ? 0 : table.partySize), 0),
          })}
        >
          <View style={{ gap: space[3] }}>
            {tables.map((booking) => (
              <Card key={booking.id}>
                <CardHeading
                  title={`${booking.time} · ${t('comida.people', { count: booking.partySize })}`}
                  trailing={
                    booking.discountPercent ? (
                      <Badge
                        label={`−${t('comida.percent', { percent: booking.discountPercent })}`}
                        tone="success"
                      />
                    ) : null
                  }
                />
                {booking.occasion === 'ninguna' ? null : (
                  <Text variant="bodySm">{t(`comida.occasion.${booking.occasion}`)}</Text>
                )}
                {booking.notes ? <Text>{booking.notes}</Text> : null}
                {/* Quien ya ha llegado no se cancela. */}
                {booking.started ? null : (
                  <View style={{ alignItems: 'flex-start' }}>
                    <Button
                      label={t('comida.cancelReservation')}
                      variant="ghost"
                      small
                      accessibilityLabel={t('comida.owner.cancelTableLabel', {
                        when: when(booking),
                      })}
                      onPress={() => setCancelling(booking)}
                    />
                  </View>
                )}
              </Card>
            ))}
          </View>
        </ListSection>
      ))}
      {all || days.length <= DAYS_SHOWN ? null : (
        <Button
          label={t('comida.owner.allTables')}
          variant="secondary"
          onPress={() => setAll(true)}
        />
      )}
      {cancelling ? (
        <ConfirmSheet
          title={t('comida.cancelReservation')}
          text={t('comida.owner.cancelTableText', {
            when: when(cancelling),
            people: t('comida.people', { count: cancelling.partySize }),
          })}
          cancelLabel={t('comida.keepReservation')}
          messages={{ CONFLICT: 'comida.owner.cancelTableLate' }}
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

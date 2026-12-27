import type { BookingDay, TableBooking } from '@lumen/contracts';
import { Badge, Button, Card, ListItem, Text, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { comidaApi } from './api';
import { useDayLabel } from './texts';

type Cancel = (booking: TableBooking) => void;

/** Las mesas de un día en el orden en que llegan, con la nota entera: ahí se escriben las alergias. */
function Tables({ tables, onCancel }: { tables: TableBooking[]; onCancel: Cancel }) {
  const { t } = useTranslation();
  const when = useWhen();
  return (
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
                accessibilityLabel={t('comida.owner.cancelTableLabel', { when: when(booking) })}
                onPress={() => onCancel(booking)}
              />
            </View>
          )}
        </Card>
      ))}
    </View>
  );
}

function useWhen() {
  const dayLabel = useDayLabel();
  return (booking: TableBooking) => `${dayLabel(booking.date)}, ${booking.time}`;
}

/** Las de un día que el panel no trae: se piden al abrirlo. */
function LaterTables({
  restaurantId,
  day,
  onCancel,
}: {
  restaurantId: string;
  day: BookingDay;
  onCancel: Cancel;
}) {
  const { data, failed, reload } = useResource(
    useCallback(() => comidaApi.dayBookings(restaurantId, day.date), [restaurantId, day.date]),
  );
  if (data) return <Tables tables={data.reservations} onCancel={onCancel} />;
  return failed ? <LoadError onRetry={reload} /> : <Loading />;
}

/**
 * Las mesas que vienen, por días y con cuánta gente se espera (COM-28): el primero, abierto; los demás
 * se abren al tocarlos. El restaurante puede cancelar una y quien reservó recibe un aviso.
 */
export function TableBookings({
  restaurantId,
  days,
  bookings,
  onChanged,
}: {
  restaurantId: string;
  days: BookingDay[];
  /** Las de los primeros días. */
  bookings: TableBooking[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const when = useWhen();
  const [cancelling, setCancelling] = useState<TableBooking | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  return (
    <>
      {days.map((day, i) => {
        const title = t('comida.owner.tablesOn', { day: dayLabel(day.date), count: day.people });
        if (i && !opened.includes(day.date))
          return (
            <ListItem
              key={day.date}
              icon="calendario"
              title={title}
              subtitle={t('comida.owner.tables', { count: day.tables })}
              chevron
              last
              onPress={() => setOpened([...opened, day.date])}
            />
          );
        const tables = bookings.filter(({ date }) => date === day.date);
        return (
          <ListSection key={day.date} title={title}>
            {tables.length ? (
              <Tables tables={tables} onCancel={setCancelling} />
            ) : (
              // Al cancelar una cambia el recuento: se vuelven a pedir.
              <LaterTables
                key={day.tables}
                restaurantId={restaurantId}
                day={day}
                onCancel={setCancelling}
              />
            )}
          </ListSection>
        );
      })}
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

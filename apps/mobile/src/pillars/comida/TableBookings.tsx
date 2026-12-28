import type { BookingDay, TableBooking } from '@lumen/contracts';
import { Badge, Button, Card, ListItem, StatusText, Text, space } from '@lumen/ui';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { comidaApi } from './api';
import { useDayLabel } from './texts';

type Cancel = (booking: TableBooking, description: string) => void;

/** Las mesas de un día en el orden en que llegan, con la nota entera: ahí se escriben las alergias. */
function Tables({
  tables,
  action,
}: {
  tables: TableBooking[];
  /** Lo que se puede hacer con cada una. */
  action: (booking: TableBooking, description: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const describe = useDescription(tables);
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
          <View style={{ alignItems: 'flex-start' }}>{action(booking, describe(booking))}</View>
        </Card>
      ))}
    </View>
  );
}

/** Cuál es, sin confundirla con otra de la misma hora y los mismos comensales. */
function useDescription(tables: TableBooking[]) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  return (booking: TableBooking) => {
    const alike = tables.filter(
      ({ time, partySize }) => time === booking.time && partySize === booking.partySize,
    );
    return [
      dayLabel(booking.date),
      booking.time,
      t('comida.people', { count: booking.partySize }),
      alike.length > 1 &&
        t('comida.owner.tableOf', { n: alike.indexOf(booking) + 1, total: alike.length }),
    ]
      .filter(Boolean)
      .join(', ');
  };
}

/** Las que vienen, cada una con su cancelar. Quien ya ha llegado no se cancela. */
function ComingTables({ tables, onCancel }: { tables: TableBooking[]; onCancel: Cancel }) {
  const { t } = useTranslation();
  return (
    <Tables
      tables={tables}
      action={(booking, table) =>
        booking.started ? null : (
          <Button
            label={t('comida.cancelReservation')}
            variant="ghost"
            small
            accessibilityLabel={t('comida.owner.cancelTableLabel', { table })}
            onPress={() => onCancel(booking, table)}
          />
        )
      }
    />
  );
}

/** Las que ya han empezado, durante un día: el local dice quién no vino, y lo corrige (COM-06). */
export function PastTables({
  tables,
  onChanged,
}: {
  tables: TableBooking[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const mark = useAction(async ({ id, noShow }: TableBooking) => {
    await comidaApi.setAttendance(id, !!noShow);
    await onChanged();
  });
  if (!tables.length) return null;
  return (
    <ListSection title={t('comida.owner.pastTables')}>
      <View style={{ gap: space[3] }}>
        <Text variant="bodySm" tone="inkMuted">
          {t('comida.owner.pastTablesText')}
        </Text>
        <StatusText message={mark.error} />
        <Tables
          tables={tables}
          action={(booking, table) => (
            <>
              {booking.noShow ? <Badge label={t('comida.owner.noShow')} /> : null}
              <Button
                label={t(booking.noShow ? 'comida.owner.came' : 'comida.owner.noShow')}
                variant="ghost"
                small
                accessibilityLabel={t(
                  booking.noShow ? 'comida.owner.cameLabel' : 'comida.owner.noShowLabel',
                  { table },
                )}
                onPress={mark.busy ? undefined : () => void mark.run(booking)}
              />
            </>
          )}
        />
      </View>
    </ListSection>
  );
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
  if (data) return <ComingTables tables={data.reservations} onCancel={onCancel} />;
  return failed ? <LoadError onRetry={reload} /> : <Loading />;
}

/**
 * Las mesas que vienen, por días y con cuánta gente se espera (COM-28): el primero, abierto; los demás
 * se abren y se cierran al tocarlos. El restaurante puede cancelar una y quien reservó recibe un aviso.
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
  const [cancelling, setCancelling] = useState<(TableBooking & { description: string }) | null>(
    null,
  );
  const cancel: Cancel = (booking, description) => setCancelling({ ...booking, description });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <>
      {days.map((day, i) => {
        const expanded = open[day.date] ?? !i;
        const tables = bookings.filter(({ date }) => date === day.date);
        return (
          <View key={day.date} style={{ gap: space[3] }}>
            <ListItem
              icon="calendario"
              title={t('comida.owner.tablesOn', { day: dayLabel(day.date), count: day.people })}
              subtitle={t('comida.owner.tables', { count: day.tables })}
              expanded={expanded}
              last
              onPress={() => setOpen({ ...open, [day.date]: !expanded })}
            />
            {!expanded ? null : tables.length ? (
              <ComingTables tables={tables} onCancel={cancel} />
            ) : (
              // Al cancelar una cambia el recuento: se vuelven a pedir.
              <LaterTables
                key={day.tables}
                restaurantId={restaurantId}
                day={day}
                onCancel={cancel}
              />
            )}
          </View>
        );
      })}
      {cancelling ? (
        <ConfirmSheet
          title={t('comida.cancelReservation')}
          text={t('comida.owner.cancelTableText', {
            table: [cancelling.description, cancelling.notes].filter(Boolean).join(' · '),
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

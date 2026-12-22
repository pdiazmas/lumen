import type { KitchenOrder, TableBooking } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Switch, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
import { useFormatDate } from '@/shell/useFormatDate';
import { hasVenueJobs, linkVenueCompany } from '@/shell/venueJobs';
import { comidaApi } from './api';
import { useDayLabel, useRatingLabel } from './texts';

/** «2 × Fricandó, 1 × Flan»: lo que hay que preparar, de un vistazo. */
const itemsLine = (order: KitchenOrder) =>
  order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ');

/**
 * Panel del restaurante (COM-28, EMP-03): lo vendido hoy, los pedidos para cocina, las reservas
 * que vienen y la carta. De cada cliente solo se ve lo que pidió o cuántos vienen, nunca quién es.
 */
export default function RestaurantPanel() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const euros = useEuros();
  const time = useFormatDate({ timeStyle: 'short' });
  const dayLabel = useDayLabel();
  const ratingLabel = useRatingLabel();
  const { data, failed, reload } = useFocusedResource(useCallback(() => comidaApi.panel(id), [id]));
  const setAvailable = async (dishId: string, available: boolean) => {
    await comidaApi.setDishAvailable(dishId, available);
    await reload();
  };
  const orderSubtitle = (order: KitchenOrder) =>
    [
      t(`comida.status.${order.status}`),
      t(`comida.mode.${order.mode}`),
      time(order.createdAt),
      ...order.items.map((item) => item.note).filter(Boolean),
    ].join(' · ');
  const bookingSubtitle = (booking: TableBooking) =>
    [booking.occasion === 'ninguna' ? '' : t(`comida.occasion.${booking.occasion}`), booking.notes]
      .filter(Boolean)
      .join(' · ');
  const name = data?.restaurant.name ?? '';
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={name || t('comida.owner.panel')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('comida.owner.addDish')}
          icon="anadir"
          variant="primary"
          block
          onPress={() => router.push({ pathname: '/comida/plato/[id]', params: { id } })}
        />
      }
    >
      {data ? (
        <StatGrid
          stats={[
            { label: t('comida.owner.ordersToday'), value: String(data.ordersToday) },
            { label: t('comida.owner.salesToday'), value: euros(data.salesTodayCents) },
          ]}
        />
      ) : null}
      {data ? (
        <View>
          <ListItem
            icon="estrella"
            title={t('comida.owner.replies')}
            subtitle={
              data.restaurant.rating
                ? ratingLabel(data.restaurant.rating)
                : t('comida.owner.noRating')
            }
            chevron
            onPress={() =>
              router.push({ pathname: '/comida/resenas/[id]', params: { id, responder: '1' } })
            }
          />
          <ListItem
            icon="banco"
            title={t('comida.settle.entry')}
            chevron
            onPress={() =>
              router.push({
                pathname: '/comida/liquidaciones/[id]',
                params: { id, nombre: name },
              })
            }
          />
          {hasVenueJobs() ? (
            <ListItem
              icon="trabajo"
              title={t('comida.owner.jobs')}
              subtitle={t('comida.owner.jobsText')}
              chevron
              onPress={() => linkVenueCompany(id, name)}
            />
          ) : null}
        </View>
      ) : null}
      {data?.orders.length ? (
        <ListSection title={t('comida.owner.kitchen')}>
          {data.orders.map((order, i) => (
            <ListItem
              key={order.id}
              title={itemsLine(order)}
              subtitle={orderSubtitle(order)}
              trailing={<Text>{euros(order.subtotalCents)}</Text>}
              last={i === data.orders.length - 1}
            />
          ))}
        </ListSection>
      ) : null}
      {data?.reservations.length ? (
        <ListSection title={t('comida.owner.tables')}>
          {data.reservations.map((booking, i) => (
            <ListItem
              key={booking.id}
              icon="calendario"
              title={`${dayLabel(booking.date)} · ${booking.time} · ${t('comida.people', { count: booking.partySize })}`}
              subtitle={bookingSubtitle(booking) || undefined}
              last={i === data.reservations.length - 1}
            />
          ))}
        </ListSection>
      ) : null}
      {data?.dishes.length ? (
        <ListSection title={t('comida.owner.menu')}>
          {data.dishes.map((dish, i) => (
            <Switch
              key={dish.id}
              label={dish.name}
              description={`${dish.section} · ${euros(dish.priceCents)}`}
              value={dish.available}
              onChange={(available) => void setAvailable(dish.id, available)}
              last={i === data.dishes.length - 1}
            />
          ))}
        </ListSection>
      ) : null}
      {data && !data.dishes.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.owner.emptyMenu')}
          text={t('comida.owner.emptyMenuText')}
        />
      ) : null}
    </Screen>
  );
}

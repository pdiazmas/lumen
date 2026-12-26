import { BOOKING_DISCOUNTS, type TableBooking } from '@lumen/contracts';
import { Button, EmptyState, ListItem, SecurityAlert, Switch } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { canShareToSocial, openVenueAds } from '@/shell/shareToSocial';
import { StatGrid } from '@/shell/StatGrid';
import { hasVenueJobs, linkVenueCompany } from '@/shell/venueJobs';
import { comidaApi } from './api';
import { EditDishEntry } from './EditDishEntry';
import { HoursEditor } from './HoursEditor';
import { KitchenOrders } from './KitchenOrders';
import { OrderClaims } from './OrderClaims';
import { useDayLabel, useRatingLabel } from './texts';
import { VenueDetailsEditor } from './VenueDetailsEditor';

/**
 * Panel del restaurante (COM-28, EMP-03): lo vendido hoy, los pedidos para cocina, las reservas
 * que vienen y la carta. De cada cliente solo se ve lo que pidió o cuántos vienen, nunca quién es.
 */
export default function RestaurantPanel() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const euros = useEuros();
  const dayLabel = useDayLabel();
  const ratingLabel = useRatingLabel();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => comidaApi.panel(id), [id]),
  );
  const setAvailable = async (dishId: string, available: boolean) => {
    await comidaApi.setDishAvailable(dishId, available);
    await reload();
  };
  const discount = useAction(async (percent: number) => {
    await comidaApi.setBookingDiscount(id, percent);
    await reload();
  });
  const bookingSubtitle = (booking: TableBooking) =>
    [booking.occasion === 'ninguna' ? '' : t(`comida.occasion.${booking.occasion}`), booking.notes]
      .filter(Boolean)
      .join(' · ');
  const name = data?.restaurant.name ?? '';
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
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
      {data?.missing.length ? (
        <SecurityAlert
          tone="info"
          title={t('comida.owner.missingTitle')}
          text={data.missing.map((gap) => t(`comida.owner.missing.${gap}`)).join(' ')}
        />
      ) : null}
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
          {canShareToSocial() ? (
            <ListItem
              icon="video"
              title={t('comida.owner.ads')}
              subtitle={t('comida.owner.adsText')}
              chevron
              onPress={() => openVenueAds(id, name, 'restaurante')}
            />
          ) : null}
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
      {data?.claims ? <OrderClaims claims={data.claims} onChanged={reload} /> : null}
      {data ? <KitchenOrders orders={data.orders} onChanged={reload} /> : null}
      {data ? (
        <VenueDetailsEditor
          key={`${data.details.description}-${data.details.seats}`}
          details={data.details}
          onSave={async (details) => {
            await comidaApi.setDetails(id, details);
            await reload();
          }}
        />
      ) : null}
      {data?.reservations.length ? (
        <HoursEditor
          hours={data.restaurant}
          onSave={async (hours) => {
            await comidaApi.setHours(id, hours);
            await reload();
          }}
        />
      ) : null}
      {data ? (
        <Choice
          title={t('comida.owner.bookingDiscount')}
          options={BOOKING_DISCOUNTS}
          value={data.restaurant.bookingDiscountPercent as (typeof BOOKING_DISCOUNTS)[number]}
          label={(percent) => (percent ? `${percent} %` : t('comida.owner.noDiscount'))}
          onChange={(percent) => void discount.run(percent)}
        />
      ) : null}
      {data ? (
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
      {data?.dishes.length ? <EditDishEntry restaurantId={id} dishes={data.dishes} /> : null}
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

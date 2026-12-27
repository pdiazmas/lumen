import {
  BOOKING_DISCOUNTS,
  type KitchenOrder,
  type OwnedDish,
  type RestaurantPanel as Panel,
} from '@lumen/contracts';
import { Button, EmptyState, ListItem, SecurityAlert, StatusText, Switch, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { usePolling } from '@/api/usePolling';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { canShareToSocial, openVenueAds } from '@/shell/shareToSocial';
import { StatGrid } from '@/shell/StatGrid';
import { hasVenueJobs, linkVenueCompany } from '@/shell/venueJobs';
import { comidaApi } from './api';
import { EditDishEntry } from './EditDishEntry';
import { FinishedOrders, KitchenOrders } from './KitchenOrders';
import { OrderClaims } from './OrderClaims';
import { TableBookings } from './TableBookings';
import { useRatingLabel } from './texts';

/** Un pedido nuevo no puede esperar a que alguien recargue. */
const REFRESH_MS = 15_000;

type Discount = (typeof BOOKING_DISCOUNTS)[number];

const SALE_ERRORS = { CONFLICT: 'comida.owner.menuFull' };

/** Cada plato se guarda por su cuenta: agotar dos seguidos no pierde el segundo. */
function DishSwitch({ dish, reload }: { dish: OwnedDish; reload: () => Promise<void> }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const save = useAction(async (available: boolean) => {
    await comidaApi.setDishAvailable(dish.id, available);
    await reload();
  }, SALE_ERRORS);
  return (
    <>
      <Switch
        label={dish.name}
        description={[
          dish.section,
          euros(dish.priceCents),
          t(dish.available ? 'comida.owner.onSale' : 'comida.owner.offSale'),
        ].join(' · ')}
        value={dish.available}
        disabled={save.busy}
        onChange={(available) => void save.run(available)}
      />
      <StatusText message={save.error} />
    </>
  );
}

/** La carta, con un interruptor por plato: a la venta o agotado. */
function Menu({ id, panel, reload }: { id: string; panel: Panel; reload: () => Promise<void> }) {
  const { t } = useTranslation();
  if (!panel.dishes.length) {
    return (
      <EmptyState
        icon="comida"
        title={t('comida.owner.emptyMenu')}
        text={t('comida.owner.emptyMenuText')}
      />
    );
  }
  return (
    <ListSection title={t('comida.owner.menu')}>
      {panel.dishes.map((dish) => (
        <DishSwitch key={dish.id} dish={dish} reload={reload} />
      ))}
      <EditDishEntry restaurantId={id} dishes={panel.dishes} />
    </ListSection>
  );
}

const finished = ({ status }: KitchenOrder) => status === 'entregado' || status === 'cancelado';

/** Lo que se cambia de vez en cuando: ficha, descuento, cobros, reseñas, anuncios y empleo. */
function Management({
  id,
  panel,
  reload,
}: {
  id: string;
  panel: Panel;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const ratingLabel = useRatingLabel();
  const { name, rating, bookingDiscountPercent } = panel.restaurant;
  const discount = useAction(async (percent: number) => {
    await comidaApi.setBookingDiscount(id, percent);
    await reload();
  });
  return (
    <ListSection title={t('comida.owner.management')}>
      <ListItem
        icon="editar"
        title={t('comida.owner.details')}
        subtitle={t('comida.owner.detailsText')}
        chevron
        onPress={() => router.push({ pathname: '/comida/editar/[id]', params: { id } })}
      />
      <ListItem
        icon="estrella"
        title={t('comida.owner.replies')}
        subtitle={rating ? ratingLabel(rating) : t('comida.owner.noRating')}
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
          router.push({ pathname: '/comida/liquidaciones/[id]', params: { id, nombre: name } })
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
      <View style={{ paddingTop: space[4], gap: space[2] }}>
        <Choice
          wrap
          title={t('comida.owner.bookingDiscount')}
          options={BOOKING_DISCOUNTS}
          value={bookingDiscountPercent as Discount}
          label={(percent) =>
            percent ? t('comida.percent', { percent }) : t('comida.owner.noDiscount')
          }
          onChange={(percent) => void discount.run(percent)}
        />
        <StatusText message={discount.error} />
      </View>
    </ListSection>
  );
}

/**
 * Panel del restaurante (COM-28, EMP-03): primero lo que corre prisa (pedidos, incidencias y mesas),
 * luego la carta y al final lo demás. De cada cliente solo se ve lo que pidió o cuántos vienen,
 * nunca quién es. Se actualiza solo mientras está a la vista.
 */
export default function RestaurantPanel() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const euros = useEuros();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => comidaApi.panel(id), [id]),
  );
  usePolling(reload, REFRESH_MS, data !== null);
  const pause = useAction(async (paused: boolean) => {
    await comidaApi.setPaused(id, paused);
    await reload();
  });
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      // Sin conexión no entran pedidos nuevos: que no parezca que está al día.
      stale={failed && !!data}
      loading={!data && !failed}
      missing={missing}
      header={
        <ScreenHeader
          title={data?.restaurant.name ?? t('comida.owner.panel')}
          leading={<BackButton />}
        />
      }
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
        <>
          {data.missing.length ? (
            <SecurityAlert
              tone="info"
              title={t('comida.owner.missingTitle')}
              text={data.missing.map((gap) => t(`comida.owner.missing.${gap}`)).join(' ')}
            />
          ) : null}
          <StatGrid
            stats={[
              { label: t('comida.owner.ordersToday'), value: String(data.ordersToday) },
              { label: t('comida.owner.salesToday'), value: euros(data.salesTodayCents) },
            ]}
          />
          <View>
            <Switch
              label={t('comida.owner.takingOrders')}
              description={t(
                data.restaurant.paused ? 'comida.owner.pausedText' : 'comida.owner.takingText',
              )}
              value={!data.restaurant.paused}
              disabled={pause.busy}
              onChange={(taking) => void pause.run(!taking)}
              last
            />
            <StatusText message={pause.error} />
          </View>
          <KitchenOrders orders={data.orders.filter((o) => !finished(o))} onChanged={reload} />
          {data.claims ? <OrderClaims claims={data.claims} onChanged={reload} /> : null}
          <TableBookings bookings={data.reservations} onChanged={reload} />
          <FinishedOrders orders={data.orders.filter(finished)} />
          <Menu id={id} panel={data} reload={reload} />
          <Management id={id} panel={data} reload={reload} />
        </>
      ) : null}
    </Screen>
  );
}

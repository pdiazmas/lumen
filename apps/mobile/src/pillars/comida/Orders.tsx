import type { Cuisine, Order } from '@lumen/contracts';
import { Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Photo } from '@/shell/Photo';
import { cuisinePhoto } from '@/shell/photos';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { repeatOrder } from './cartStore';
import { isActive, useOrderStatus } from './texts';

type Cuisines = ReadonlyMap<string, Cuisine>;

/**
 * La cocina de cada local, para ponerle foto a sus pedidos: el pedido solo guarda el nombre. Si la
 * lista no llega, los pedidos salen con la foto genérica.
 */
function useCuisines(): Cuisines {
  const { data } = useResource(loadCuisines);
  return data ?? NO_CUISINES;
}

const NO_CUISINES: Cuisines = new Map();

async function loadCuisines(): Promise<Cuisines> {
  const { restaurants } = await comidaApi.restaurants({});
  return new Map(restaurants.map((restaurant) => [restaurant.id, restaurant.cuisine]));
}

function OrderRows({
  title,
  orders,
  cuisines,
}: {
  title: string;
  orders: Order[];
  cuisines: Cuisines;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const status = useOrderStatus();
  const date = useFormatDate({ dateStyle: 'medium' });
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      {orders.map((order, i) => {
        const active = isActive(order);
        return (
          <ListItem
            key={order.id}
            leading={<Photo source={cuisinePhoto(cuisines.get(order.restaurantId))} thumb="sm" />}
            title={order.restaurantName}
            subtitle={active ? status(order) : `${status(order)} · ${date(order.createdAt)}`}
            amount={euros(order.totalCents)}
            trailingControl={!active}
            trailing={
              active ? undefined : (
                <Button
                  label={t('comida.repeat')}
                  accessibilityLabel={`${t('comida.repeat')}, ${order.restaurantName}`}
                  variant="ghost"
                  small
                  onPress={() => {
                    repeatOrder(order);
                    router.push('/comida/carrito');
                  }}
                />
              )
            }
            last={i === orders.length - 1}
            onPress={() =>
              router.push({ pathname: '/comida/pedido/[id]', params: { id: order.id } })
            }
          />
        );
      })}
    </ListSection>
  );
}

/** Mis pedidos (m-com-pedidos): los que están en marcha y los anteriores, que se pueden repetir. */
export default function Orders() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(comidaApi.orders);
  const cuisines = useCuisines();
  const orders = data?.orders ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.orders')} leading={<BackButton />} />}
    >
      <OrderRows title={t('comida.ongoing')} orders={orders.filter(isActive)} cuisines={cuisines} />
      <OrderRows
        title={t('comida.past')}
        orders={orders.filter((order) => !isActive(order))}
        cuisines={cuisines}
      />
      {data && !orders.length ? (
        <EmptyState icon="comida" title={t('comida.noOrders')} text={t('comida.noOrdersText')} />
      ) : null}
    </Screen>
  );
}

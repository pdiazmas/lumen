import { ORDERS_SHOWN, type Order } from '@lumen/contracts';
import { Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useGrowingList } from '@/api/useGrowingList';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadMore } from '@/shell/LoadMore';
import { Photo } from '@/shell/Photo';
import { cuisinePhoto } from '@/shell/photos';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { isActive, useOrderStatus } from './texts';
import { useRepeatOrder } from './useRepeatOrder';

function OrderRows({
  title,
  orders,
  repeating,
  onRepeat,
}: {
  title: string;
  orders: Order[];
  /** El que se está mirando si se puede repetir. */
  repeating: string | null;
  onRepeat: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const status = useOrderStatus();
  const date = useFormatDate({ dateStyle: 'medium' });
  const moment = useFormatDate({ dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      {orders.map((order, i) => {
        const active = isActive(order);
        return (
          <View key={order.id}>
            <ListItem
              leading={<Photo source={cuisinePhoto(order.cuisine)} thumb="sm" />}
              title={order.restaurantName}
              subtitle={active ? status(order) : `${status(order)} · ${date(order.createdAt)}`}
              amount={euros(order.totalCents)}
              last={!active || i === orders.length - 1}
              onPress={() =>
                router.push({ pathname: '/comida/pedido/[id]', params: { id: order.id } })
              }
            />
            {active ? null : (
              <View style={{ alignItems: 'flex-end' }}>
                <Button
                  label={t('comida.repeat')}
                  accessibilityLabel={`${t('comida.repeat')}, ${order.restaurantName}, ${moment(order.createdAt)}`}
                  variant="ghost"
                  small
                  loading={repeating === order.id}
                  onPress={() => onRepeat(order)}
                />
              </View>
            )}
          </View>
        );
      })}
    </ListSection>
  );
}

const ordersPage = async (before?: string) => {
  const { orders } = await comidaApi.orders(before);
  return { items: orders, next: orders.length < ORDERS_SHOWN ? undefined : orders.at(-1)?.id };
};

/** Mis pedidos (m-com-pedidos): los que están en marcha y los anteriores, que se pueden repetir. */
export default function Orders() {
  const { t } = useTranslation();
  const list = useGrowingList(ordersPage);
  const orders = list.items ?? [];
  const { repeat, repeating, sheet } = useRepeatOrder();
  return (
    <Screen
      onRefresh={list.reload}
      failed={list.failed && !list.items}
      stale={list.failed && !!list.items}
      loading={!list.items && !list.failed}
      header={<ScreenHeader title={t('comida.orders')} leading={<BackButton />} />}
    >
      <OrderRows
        title={t('comida.ongoing')}
        orders={orders.filter(isActive)}
        repeating={repeating}
        onRepeat={repeat}
      />
      <OrderRows
        title={t('comida.past')}
        orders={orders.filter((order) => !isActive(order))}
        repeating={repeating}
        onRepeat={repeat}
      />
      <LoadMore {...list} />
      {sheet}
      {list.items && !orders.length ? (
        <EmptyState icon="comida" title={t('comida.noOrders')} text={t('comida.noOrdersText')} />
      ) : null}
    </Screen>
  );
}

import { ORDERS_SHOWN, type Order } from '@lumen/contracts';
import { Button, EmptyState, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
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
  onRepeat,
}: {
  title: string;
  orders: Order[];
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

/** Mis pedidos (m-com-pedidos): los que están en marcha y los anteriores, que se pueden repetir. */
export default function Orders() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(comidaApi.orders);
  /** Todo lo que se veía al pedir más: lo reciente se pone al día aparte. */
  const [older, setOlder] = useState<Order[]>([]);
  const [ended, setEnded] = useState(false);
  const recent = data?.orders ?? [];
  const known = new Set(recent.map((order) => order.id));
  const orders = [...recent, ...older.filter((order) => !known.has(order.id))];
  const last = !ended && orders.length >= ORDERS_SHOWN ? orders.at(-1)! : null;
  const more = useAction(async (before: string) => {
    const page = await comidaApi.ordersBefore(before);
    setOlder([...orders, ...page.orders]);
    setEnded(page.orders.length < ORDERS_SHOWN);
  });
  const { repeat, sheet } = useRepeatOrder();
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.orders')} leading={<BackButton />} />}
    >
      <OrderRows title={t('comida.ongoing')} orders={orders.filter(isActive)} onRepeat={repeat} />
      <OrderRows
        title={t('comida.past')}
        orders={orders.filter((order) => !isActive(order))}
        onRepeat={repeat}
      />
      <LoadMore
        next={last?.id ?? null}
        moreFailed={!!more.error}
        busy={more.busy}
        more={() => last && void more.run(last.id)}
      />
      {sheet}
      {data && !orders.length ? (
        <EmptyState icon="comida" title={t('comida.noOrders')} text={t('comida.noOrdersText')} />
      ) : null}
    </Screen>
  );
}

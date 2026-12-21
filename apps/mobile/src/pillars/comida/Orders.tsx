import type { Order } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { repeatOrder } from './cartStore';
import { isActive, useOrderStatus } from './texts';

function OrderRows({ title, orders }: { title: string; orders: Order[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const status = useOrderStatus();
  const date = useFormatDate({ dateStyle: 'medium' });
  if (!orders.length) return null;
  return (
    <View>
      <Text variant="titleSm" accessibilityRole="header">
        {title}
      </Text>
      {orders.map((order, i) => {
        const active = isActive(order);
        return (
          <ListItem
            key={order.id}
            icon="comida"
            title={order.restaurantName}
            subtitle={active ? status(order) : `${status(order)} · ${date(order.createdAt)}`}
            amount={euros(order.totalCents)}
            trailing={
              active ? undefined : (
                <Button
                  label={t('comida.repeat')}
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
    </View>
  );
}

/** Mis pedidos (m-com-pedidos): los que están en marcha y los anteriores, que se pueden repetir. */
export default function Orders() {
  const { t } = useTranslation();
  const { data, failed } = useFocusedResource(comidaApi.orders);
  const orders = data?.orders ?? [];
  return (
    <Screen header={<ScreenHeader title={t('comida.orders')} leading={<BackButton />} />}>
      <OrderRows title={t('comida.ongoing')} orders={orders.filter(isActive)} />
      <OrderRows title={t('comida.past')} orders={orders.filter((order) => !isActive(order))} />
      {data && !orders.length ? (
        <EmptyState icon="comida" title={t('comida.noOrders')} text={t('comida.noOrdersText')} />
      ) : null}
      {!data && failed ? <EmptyState icon="sin-conexion" title={t('comida.loadFailed')} /> : null}
    </Screen>
  );
}

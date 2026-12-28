import type { ShopOrder } from '@lumen/contracts';
import { Button, EmptyState, StatusText } from '@lumen/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedList } from '@/api/useFocusedList';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useShortDate } from '@/shell/useShortDate';
import { OrderRows } from './OrderRows';
import { ordersPage } from './pages';

import { RowSkeleton } from './skeletons';
import { isOngoing, stageOf } from './texts';

function Rows(list: { title: string; orders: ShopOrder[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useShortDate();
  return (
    <OrderRows
      {...list}
      line={(order) => {
        // El punto baja de línea con la fecha: solo al final de la anterior no separa nada.
        const when = `· ${date(order.createdAt)}`.replaceAll(' ', '\u00a0');
        return `${t(`tienda.status.${stageOf(order)}`)} · ${order.shopName} ${when}`;
      }}
      amount={(order) => euros(order.totalCents)}
      onOpen={({ id }) => router.push({ pathname: '/tienda/pedido/[id]', params: { id } })}
    />
  );
}

/** Mis compras en la Tienda: las que están en camino y las anteriores (TIE-04). */
export default function Orders() {
  const { t } = useTranslation();
  const { hecha } = useLocalSearchParams<{ hecha?: string }>();
  const list = useFocusedList(ordersPage);
  const orders = list.items;
  // Al volver más tarde ya no viene de comprar.
  const [seen, setSeen] = useState(false);
  useFocusEffect(useCallback(() => () => setSeen(true), []));
  return (
    <Screen
      onRefresh={list.reload}
      failed={list.failed && !orders}
      stale={list.failed && !!orders && !list.moreFailed}
      header={<ScreenHeader title={t('tienda.orders')} leading={<BackButton />} />}
    >
      <StatusText tone="ink" message={hecha && !seen ? t('tienda.purchaseDone') : null} />
      {orders ? (
        <>
          <Rows title={t('tienda.ongoing')} orders={orders.filter(isOngoing)} />
          <Rows title={t('tienda.past')} orders={orders.filter((order) => !isOngoing(order))} />
        </>
      ) : list.failed ? null : (
        <RowSkeleton rows={4} />
      )}
      <LoadMore {...list} />
      {orders && !orders.length ? (
        <EmptyState
          icon="tienda"
          title={t('tienda.noOrders')}
          text={t('tienda.noOrdersText')}
          action={
            <Button
              label={t('tienda.seeProducts')}
              variant="secondary"
              onPress={() => router.dismissTo('/tienda')}
            />
          }
        />
      ) : null}
    </Screen>
  );
}

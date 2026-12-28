import type { ShopOrder } from '@lumen/contracts';
import { Button, EmptyState, StatusText } from '@lumen/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedList } from '@/api/useFocusedList';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { ordersPage } from './pages';
import { ProductRow } from './ProductRow';
import { RowSkeleton } from './skeletons';
import { isOngoing, itemTitle } from './texts';

function Rows({ title, orders }: { title: string; orders: ShopOrder[] }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      {orders.map(({ id, items, status, createdAt, totalCents }, i) => (
        <ProductRow
          key={id}
          photoId={items[0]!.photoId}
          title={items.map(itemTitle).join(', ')}
          // La talla va al final: cortada, dos compras distintas parecerían la misma.
          fullText
          subtitle={`${t(`tienda.status.${status}`)} · ${date(createdAt)}`}
          amount={euros(totalCents)}
          last={i === orders.length - 1}
          onPress={() => router.push({ pathname: '/tienda/pedido/[id]', params: { id } })}
        />
      ))}
    </ListSection>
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

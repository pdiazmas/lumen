import type { ShopOrder } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { ProductRow } from './ProductRow';
import { RowSkeleton } from './skeletons';
import { isOngoing, itemTitle } from './texts';
import { usePages } from './usePages';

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
  const { orders, failed, reload, more } = usePages(tiendaApi.orders);
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      header={<ScreenHeader title={t('tienda.orders')} leading={<BackButton />} />}
    >
      {orders ? (
        <>
          <Rows title={t('tienda.ongoing')} orders={orders.filter(isOngoing)} />
          <Rows title={t('tienda.past')} orders={orders.filter((order) => !isOngoing(order))} />
        </>
      ) : (
        <RowSkeleton rows={4} />
      )}
      {more ? <Button label={t('tienda.more')} variant="ghost" onPress={more} /> : null}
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

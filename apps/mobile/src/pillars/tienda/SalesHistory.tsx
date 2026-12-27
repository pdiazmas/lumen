import type { SellerOrder } from '@lumen/contracts';
import { EmptyState } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { salesPage } from './pages';
import { SaleRows } from './SaleRows';
import { SaleSheet } from './SaleSheet';
import { RowSkeleton } from './skeletons';

/** Todas las ventas de la tienda propia, de la última a la primera (TIE-09). */
export default function SalesHistory() {
  const { t } = useTranslation();
  const list = useFocusedList(salesPage);
  const orders = list.items;
  const [open, setOpen] = useState<SellerOrder | null>(null);
  return (
    <Screen
      onRefresh={list.reload}
      failed={list.failed && !orders}
      stale={list.failed && !!orders && !list.moreFailed}
      header={<ScreenHeader title={t('tienda.sell.allSales')} leading={<BackButton />} />}
    >
      {orders ? (
        <SaleRows title={t('tienda.sell.newestFirst')} orders={orders} onOpen={setOpen} />
      ) : (
        <RowSkeleton rows={5} />
      )}
      <LoadMore {...list} />
      {orders && !orders.length ? (
        <EmptyState
          icon="tienda"
          title={t('tienda.sell.noSales')}
          text={t('tienda.sell.noSalesText')}
        />
      ) : null}
      {open ? (
        <SaleSheet
          order={open}
          onClose={() => setOpen(null)}
          onChanged={async () => {
            setOpen(null);
            await list.reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

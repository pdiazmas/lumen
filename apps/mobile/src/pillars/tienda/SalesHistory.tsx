import { EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { salesPage } from './pages';
import { SaleRows } from './SaleRows';
import { RowSkeleton } from './skeletons';
import { useSaleSheet } from './useSaleSheet';

/** Todas las ventas de la tienda propia, de la última a la primera (TIE-09). */
export default function SalesHistory() {
  const { t } = useTranslation();
  const list = useFocusedList(salesPage);
  const orders = list.items;
  const { open, note, sheet } = useSaleSheet(list.reload);
  return (
    <Screen
      onRefresh={list.reload}
      failed={list.failed && !orders}
      stale={list.failed && !!orders && !list.moreFailed}
      header={<ScreenHeader title={t('tienda.sell.allSales')} leading={<BackButton />} />}
    >
      {note}
      {orders ? (
        <SaleRows title={t('tienda.sell.newestFirst')} orders={orders} onOpen={open} />
      ) : list.failed ? null : (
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
      {sheet}
    </Screen>
  );
}

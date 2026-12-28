import { EmptyState } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { salesPage, waitingSalesPage } from './pages';
import { SaleRows } from './SaleRows';
import { RowSkeleton } from './skeletons';
import { useSaleSheet } from './useSaleSheet';

/** Las ventas de la tienda propia (TIE-09): todas o, con `pendientes`, solo las que esperan algo. */
export default function SalesHistory() {
  const { t } = useTranslation();
  const { pendientes, venta } = useLocalSearchParams<{ pendientes?: string; venta?: string }>();
  const list = useFocusedList(pendientes ? waitingSalesPage : salesPage);
  const orders = list.items;
  const { open, note, stepKey, sheet } = useSaleSheet(list.reload, venta);
  return (
    <Screen
      onRefresh={list.reload}
      resetKey={stepKey}
      failed={list.failed && !orders}
      stale={list.failed && !!orders && !list.moreFailed}
      header={
        <ScreenHeader
          title={t(pendientes ? 'tienda.sell.pending' : 'tienda.sell.allSales')}
          leading={<BackButton />}
        />
      }
    >
      {note}
      {orders ? (
        <SaleRows
          title={t(pendientes ? 'tienda.sell.dueFirst' : 'tienda.sell.newestFirst')}
          orders={orders}
          onOpen={open}
        />
      ) : list.failed ? null : (
        <RowSkeleton rows={5} />
      )}
      <LoadMore {...list} />
      {orders && !orders.length ? (
        <EmptyState
          icon="tienda"
          title={t(pendientes ? 'tienda.sell.nothingPending' : 'tienda.sell.noSales')}
          text={t(pendientes ? 'tienda.sell.nothingPendingText' : 'tienda.sell.noSalesText')}
        />
      ) : null}
      {sheet}
    </Screen>
  );
}

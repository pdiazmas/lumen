import type { SellerOrder } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { sellerApi } from './api';
import { SaleRows } from './SaleRows';
import { SaleSheet } from './SaleSheet';
import { RowSkeleton } from './skeletons';
import { usePages } from './usePages';

/** Todas las ventas de la tienda propia, de la última a la primera (TIE-09). */
export default function SalesHistory() {
  const { t } = useTranslation();
  const { orders, failed, reload, more } = usePages(sellerApi.sales);
  const [open, setOpen] = useState<SellerOrder | null>(null);
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      header={<ScreenHeader title={t('tienda.sell.allSales')} leading={<BackButton />} />}
    >
      {orders ? (
        <SaleRows title={t('tienda.sell.newestFirst')} orders={orders} onOpen={setOpen} />
      ) : (
        <RowSkeleton rows={5} />
      )}
      {more ? <Button label={t('tienda.more')} variant="ghost" onPress={more} /> : null}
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
            await reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

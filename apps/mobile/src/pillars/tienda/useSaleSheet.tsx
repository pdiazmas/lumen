import type { SellerOrder } from '@lumen/contracts';
import { StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SaleSheet } from './SaleSheet';
import { useOrderStep } from './useOrderStep';

/** Abrir una venta y, al hacer algo con ella, cerrarla, poner la lista al día y decir qué ha pasado. */
export function useSaleSheet(reload: () => Promise<unknown>) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<SellerOrder | null>(null);
  const [done, setDone] = useState(false);
  const { take, moved } = useOrderStep(reload);
  const said = moved ? t('tienda.moved') : done ? t('tienda.sell.done') : null;
  return {
    open: (next: SellerOrder) => {
      setDone(false);
      setOrder(next);
    },
    note: <StatusText tone="ink" message={order ? null : said} />,
    sheet: order ? (
      <SaleSheet
        order={order}
        onClose={() => setOrder(null)}
        onStep={async (step) => {
          await take(async () => {
            await step();
            await reload();
          });
          setDone(true);
          setOrder(null);
        }}
      />
    ) : null,
  };
}

import type { SellerOrder } from '@lumen/contracts';
import { StatusText } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sellerApi } from './api';
import { SaleSheet } from './SaleSheet';
import { useOrderStep } from './useOrderStep';

/**
 * Abrir una venta y, al hacer algo con ella, cerrarla, poner la lista al día y decir qué ha pasado.
 * Con `saleId` se abre esa al entrar: se llega desde un aviso o desde el cobro en Banco.
 */
export function useSaleSheet(reload: () => Promise<unknown>, saleId?: string) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<SellerOrder | null>(null);
  const [done, setDone] = useState(0);
  const { take, moved } = useOrderStep(reload);
  useEffect(() => {
    if (!saleId) return;
    let here = true;
    // Si no se puede leer, la lista de debajo sigue sirviendo para encontrarla.
    sellerApi.sale(saleId).then(
      (sale) => here && setOrder(sale),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [saleId]);
  const said = moved ? t('tienda.moved') : done ? t('tienda.sell.done') : null;
  return {
    open: (next: SellerOrder) => {
      setDone(0);
      setOrder(next);
    },
    /** Cambia con cada paso: la pantalla sube arriba, donde se dice. */
    stepKey: String(done),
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
          setDone(Date.now());
          setOrder(null);
        }}
      />
    ) : null,
  };
}

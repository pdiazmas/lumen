import type { SellerOrder } from '@lumen/contracts';
import { Button, StatusText, space, SheetGroup } from '@lumen/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useStillOpen } from '@/shell/useStillOpen';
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
  const [lost, setLost] = useState(false);
  const { take, moved } = useOrderStep(reload);
  const here = useStillOpen();
  // Si mientras carga se toca otra venta, manda la que se ha tocado.
  const touched = useRef(false);
  const openLinked = useCallback(async () => {
    if (!saleId) return;
    touched.current = false;
    setLost(false);
    const sale = await sellerApi.sale(saleId).catch(() => null);
    if (!here.current || touched.current) return;
    setOrder(sale);
    setLost(!sale);
  }, [saleId, here]);
  useEffect(() => {
    void openLinked();
  }, [openLinked]);
  const said = moved ? t('tienda.moved') : done ? t('tienda.sell.done') : null;
  return {
    open: (next: SellerOrder) => {
      touched.current = true;
      setLost(false);
      setDone(0);
      setOrder(next);
    },
    /** Cambia con cada paso: la pantalla sube arriba, donde se dice. */
    stepKey: String(done),
    note: lost ? (
      <View style={{ gap: space[2] }}>
        <StatusText message={t('tienda.sell.saleLost')} />
        <Button
          label={t('common.retry')}
          variant="secondary"
          small
          onPress={() => void openLinked()}
        />
      </View>
    ) : (
      <StatusText tone="ink" message={order ? null : said} />
    ),
    sheet: order ? (
      <SheetGroup>
        <SaleSheet
          key={order.id}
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
      </SheetGroup>
    ) : null,
  };
}

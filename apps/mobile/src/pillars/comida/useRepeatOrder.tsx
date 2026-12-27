import type { Order } from '@lumen/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { repeatOrder, useCart } from './cartStore';

/**
 * Repetir un pedido y abrir el carrito. Si ya había algo en él, antes se pregunta: repetir lo
 * sustituye. `sheet` es esa pregunta, para pintarla en la pantalla.
 */
export function useRepeatOrder() {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<Order | null>(null);
  const go = (order: Order) => {
    repeatOrder(order);
    router.push('/comida/carrito');
  };
  const repeat = (order: Order) => (useCart.getState().lines.length ? setAsking(order) : go(order));
  const sheet = asking ? (
    <ConfirmSheet
      title={t('comida.replaceCart')}
      text={t('comida.replaceCartText')}
      onConfirm={async () => {
        setAsking(null);
        go(asking);
      }}
      onClose={() => setAsking(null)}
    />
  ) : null;
  return { repeat, sheet };
}

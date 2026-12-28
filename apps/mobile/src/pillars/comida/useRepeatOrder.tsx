import type { Order } from '@lumen/contracts';
import { Button, Sheet, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { comidaApi } from './api';
import { repeatOrder, useCart } from './cartStore';

/** Si el local ya no está. Con cualquier otro fallo se sigue: el carrito vuelve a pedir la carta. */
const isGone = (restaurantId: string) =>
  comidaApi.restaurant(restaurantId).then(
    () => false,
    (error: unknown) => error instanceof ApiError && error.code === 'NOT_FOUND',
  );

/**
 * Repetir un pedido y abrir el carrito. Si ya había algo en él, antes se pregunta: repetir lo
 * sustituye. Si el local ha cerrado se dice y el carrito se queda como estaba. `sheet` es lo que haya
 * que preguntar o decir, para pintarlo en la pantalla; `repeating`, el pedido que se está mirando.
 */
export function useRepeatOrder() {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<Order | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const go = (order: Order) => {
    repeatOrder(order);
    router.push('/comida/carrito');
  };
  const [repeating, setRepeating] = useState<string | null>(null);
  const look = useAction(async (order: Order) => {
    setRepeating(order.id);
    const gone = await isGone(order.restaurantId).finally(() => setRepeating(null));
    if (gone) return setClosed(order.restaurantName);
    return useCart.getState().lines.length ? setAsking(order) : go(order);
  });
  const close = () => setClosed(null);
  const sheet = closed ? (
    <Sheet visible title={t('comida.venueGone')} onClose={close}>
      <Text>{t('comida.venueGoneText', { name: closed })}</Text>
      <Button label={t('common.close')} variant="secondary" block onPress={close} />
    </Sheet>
  ) : asking ? (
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
  return { repeat: (order: Order) => void look.run(order), repeating, sheet };
}

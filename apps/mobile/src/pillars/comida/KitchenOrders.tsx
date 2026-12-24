import type { KitchenOrder } from '@lumen/contracts';
import { Button, ListItem, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';

/** «2 × Fricandó, 1 × Flan»: lo que hay que preparar, de un vistazo. */
const itemsLine = (order: KitchenOrder) =>
  order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ');

/**
 * Pedidos para cocina (COM-28): qué preparar, cómo se entrega y las notas. Mientras un pedido no
 * ha salido, el restaurante puede rechazarlo y el cliente recupera todo.
 */
export function KitchenOrders({
  orders,
  onChanged,
}: {
  orders: KitchenOrder[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const time = useFormatDate({ timeStyle: 'short' });
  const [rejecting, setRejecting] = useState<KitchenOrder | null>(null);
  const reject = async (order: KitchenOrder) => {
    await comidaApi.rejectOrder(order.id);
    setRejecting(null);
    await onChanged();
  };
  const subtitle = (order: KitchenOrder) =>
    [
      t(`comida.status.${order.status}`),
      t(`comida.mode.${order.mode}`),
      time(order.createdAt),
      ...order.items.map((item) => item.note).filter(Boolean),
    ].join(' · ');
  if (!orders.length) return null;
  return (
    <ListSection title={t('comida.owner.kitchen')}>
      {orders.map((order, i) => (
        <ListItem
          key={order.id}
          title={itemsLine(order)}
          subtitle={subtitle(order)}
          trailing={
            order.canReject ? (
              <Button
                label={t('comida.owner.reject')}
                variant="ghost"
                small
                accessibilityLabel={t('comida.owner.rejectLabel', { items: itemsLine(order) })}
                onPress={() => setRejecting(order)}
              />
            ) : (
              <Text>{euros(order.subtotalCents)}</Text>
            )
          }
          last={i === orders.length - 1}
        />
      ))}
      {rejecting ? (
        <ConfirmSheet
          title={t('comida.owner.rejectOrder')}
          text={t('comida.owner.rejectText')}
          onConfirm={() => reject(rejecting)}
          onClose={() => setRejecting(null)}
        />
      ) : null}
    </ListSection>
  );
}

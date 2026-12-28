import type { KitchenOrder } from '@lumen/contracts';
import { Badge, Button, Card, ListItem, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useEuros } from '@/purchases/useEuros';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { comidaApi } from './api';
import { issueReasonKey, shortCode, statusKey, useClock } from './texts';

/** Las partes de un pedido de grupo, seguidas: se preparan y se entregan juntas (COM-14). */
const byGroup = (orders: KitchenOrder[]) =>
  orders.flatMap((order, i) => {
    if (!order.groupId) return [order];
    const parts = orders.filter((other) => other.groupId === order.groupId);
    return orders.indexOf(parts[0]!) === i ? parts : [];
  });

/**
 * Un pedido entero: cada plato en su línea con su nota debajo. Nada se corta, porque ahí va la
 * alergia de quien lo come.
 */
function KitchenCard({ order, onReject }: { order: KitchenOrder; onReject: () => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const time = useClock();
  const code = shortCode(order.id);
  return (
    <Card>
      <CardHeading
        title={t('comida.orderCode', { code })}
        subtitle={[
          t(`comida.mode.${order.mode}`),
          order.readyAt
            ? t('comida.owner.readyFor', { time: time(order.readyAt) })
            : time(order.createdAt),
        ].join(' · ')}
        trailing={
          <Badge label={t(statusKey(order))} tone={order.canReject ? 'success' : 'neutral'} />
        }
      />
      {order.groupId ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('comida.owner.groupPart', { code: shortCode(order.groupId) })}
        </Text>
      ) : null}
      <View style={{ gap: space[2] }}>
        {order.items.map((item, i) => (
          <View key={`${item.name}-${i}`}>
            <Text>{`${item.quantity} × ${item.name}`}</Text>
            {item.note ? (
              <Text variant="label" tone="danger">
                {t('comida.owner.note', { note: item.note })}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text tone="inkMuted">{euros(order.subtotalCents)}</Text>
        {order.canReject ? (
          <Button
            label={t('comida.owner.reject')}
            variant="ghost"
            small
            accessibilityLabel={t('comida.owner.rejectLabel', { code })}
            onPress={onReject}
          />
        ) : null}
      </View>
    </Card>
  );
}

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
  const [rejecting, setRejecting] = useState<KitchenOrder | null>(null);
  const [late, setLate] = useState(false);
  const reject = async (order: KitchenOrder) => {
    try {
      await comidaApi.rejectOrder(order.id);
      setLate(false);
    } catch (error) {
      // Ya ha salido o lo ha cancelado el cliente: repetirlo no serviría.
      if (!(error instanceof ApiError && error.code === 'CONFLICT')) throw error;
      setLate(true);
    }
    setRejecting(null);
    await onChanged();
  };
  if (!orders.length) return null;
  return (
    <ListSection title={t('comida.owner.kitchen')}>
      <View style={{ gap: space[3] }}>
        <StatusText message={late ? t('comida.owner.rejectLate') : null} />
        {byGroup(orders).map((order) => (
          <KitchenCard key={order.id} order={order} onReject={() => setRejecting(order)} />
        ))}
      </View>
      {rejecting ? (
        <ConfirmSheet
          title={t('comida.owner.rejectLabel', { code: shortCode(rejecting.id) })}
          text={t('comida.owner.rejectText')}
          onConfirm={() => reject(rejecting)}
          onClose={() => setRejecting(null)}
        />
      ) : null}
    </ListSection>
  );
}

/** Una línea por pedido: qué llevaba y, si se devolvió algo, cuánto y por qué. */
export function OrderLines({
  orders,
  when,
}: {
  orders: KitchenOrder[];
  /** Cómo se dice cuándo se pidió. */
  when: (iso: string) => string;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  return orders.map((order, i) => (
    <ListItem
      key={order.id}
      fullText
      title={t('comida.orderCode', { code: shortCode(order.id) })}
      subtitle={[
        t(statusKey(order)),
        when(order.createdAt),
        order.items.map((item) => `${item.quantity} × ${item.name}`).join(', '),
        order.returnedCents && t('comida.owner.returned', { amount: euros(order.returnedCents) }),
        order.complaint && t(issueReasonKey(order.complaint.reason, order.mode)),
        order.complaint?.text,
        order.verdict && t(`comida.owner.verdict.${order.verdict}`),
        order.underReview && t('comida.owner.underReview'),
      ]
        .filter(Boolean)
        .join(' · ')}
      amount={euros(order.subtotalCents)}
      last={i === orders.length - 1}
    />
  ));
}

/** Lo que cocina ya no tiene que preparar. */
export function DoneOrders({ title, orders }: { title: string; orders: KitchenOrder[] }) {
  const time = useClock();
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      <OrderLines orders={orders} when={time} />
    </ListSection>
  );
}

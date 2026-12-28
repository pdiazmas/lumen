import type { Order } from '@lumen/contracts';
import { Button, KeyValue, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { comidaApi } from './api';

function cancelText({ cancellation, totalCents, subtotalCents, groupId, status }: Order) {
  if (cancellation.refundCents === totalCents) return 'comida.cancelFreeText';
  // Quien pagó el envío de un grupo lo deja pagado para los demás.
  if (groupId && status === 'recibido' && cancellation.refundCents === subtotalCents) {
    return 'comida.cancelGroupText';
  }
  return cancellation.refundCents ? 'comida.cancelLateText' : 'comida.cancelNoRefundText';
}

/** Cancelar (m-com-cancelar; COM-38): antes de confirmar se dice cuánto vuelve y cuánto no. */
export function CancelSheet({
  order,
  onChanged,
  onCancelled,
  onClose,
}: {
  order: Order;
  /** El pedido ya no está como se ve aquí: hay que volver a pedirlo. */
  onChanged: () => Promise<void>;
  onCancelled: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const { allowed, refundCents } = order.cancellation;
  const cancel = useAction(async () => {
    try {
      await comidaApi.cancelOrder(order.id, refundCents);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFLICT') await onChanged();
      throw error;
    }
    onCancelled();
  });
  const changed = allowed
    ? t('comida.cancelChanged', { amount: euros(refundCents) })
    : t('comida.cancelFailed');
  return (
    <Sheet visible title={t('comida.cancelTitle')} onClose={onClose} busy={cancel.busy}>
      <Text tone="inkMuted">{t(cancelText(order))}</Text>
      <View>
        <KeyValue label={t('comida.refunded')} value={euros(refundCents)} />
        <KeyValue
          label={t('comida.notRefunded')}
          value={euros(order.totalCents - refundCents)}
          last
        />
      </View>
      <StatusText message={cancel.errorCode === 'CONFLICT' ? changed : cancel.error} />
      <View style={{ gap: space[2] }}>
        <Button
          label={t('comida.cancelOrder')}
          variant="danger"
          block
          loading={cancel.busy}
          onPress={allowed ? () => void cancel.run() : undefined}
        />
        <Button
          label={t('comida.keepOrder')}
          variant="secondary"
          block
          onPress={cancel.busy ? undefined : onClose}
        />
      </View>
    </Sheet>
  );
}

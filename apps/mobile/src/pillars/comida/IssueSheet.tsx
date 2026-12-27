import {
  AUTO_REFUND_MAX_CENTS,
  CLAIM_REVIEW_HOURS,
  ISSUE_REASONS,
  ISSUE_TEXT_MAX,
  type IssueReason,
  type Order,
} from '@lumen/contracts';
import { Button, Checkbox, Chip, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { comidaApi } from './api';
import { issueReasonKey } from './texts';

/**
 * Reclamar un pedido entregado (COM-26): qué ha pasado y con qué platos. Antes de enviar se ve
 * cuánto vuelve a la cuenta.
 */
export function IssueSheet({
  order,
  onDone,
  onClose,
}: {
  order: Order;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [reason, setReason] = useState<IssueReason>('falta-algo');
  const [items, setItems] = useState<number[]>([]);
  const [text, setText] = useState('');
  const whole = reason === 'no-llego';
  const refundCents = whole
    ? order.totalCents
    : items.reduce((sum, i) => sum + order.items[i]!.unitPriceCents * order.items[i]!.quantity, 0);
  // Solo una parte pequeña del pedido se devuelve al momento; el resto lo revisa el restaurante.
  const reviewed =
    whole || items.length === order.items.length || refundCents > AUTO_REFUND_MAX_CENTS;
  const send = useAction(async () => {
    try {
      await comidaApi.reportOrder(order.id, { reason, items: whole ? [] : items, text });
    } catch (error) {
      // Ya se envió antes o ha pasado el plazo: el pedido lo cuenta.
      if (!(error instanceof ApiError && error.code === 'CONFLICT')) throw error;
    }
    onDone();
  });
  return (
    <Sheet visible title={t('comida.issue.title')} onClose={onClose}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {ISSUE_REASONS.map((item) => (
          <Chip
            key={item}
            label={t(issueReasonKey(item, order.mode))}
            selected={reason === item}
            onPress={() => setReason(item)}
          />
        ))}
      </View>
      {whole ? null : (
        <View>
          {order.items.map((item, i) => (
            <Checkbox
              key={`${item.name}-${i}`}
              label={`${item.quantity} × ${item.name}`}
              value={items.includes(i)}
              onChange={(on) => setItems(on ? [...items, i] : items.filter((n) => n !== i))}
            />
          ))}
        </View>
      )}
      <TextField
        label={t('comida.issue.text')}
        help={t('common.optional')}
        value={text}
        onChangeText={setText}
        maxLength={ISSUE_TEXT_MAX}
        multiline
      />
      {reviewed || refundCents ? (
        <Text tone="inkMuted">
          {t(reviewed ? 'comida.issue.review' : 'comida.issue.refund', {
            amount: euros(refundCents),
            hours: CLAIM_REVIEW_HOURS,
          })}
        </Text>
      ) : null}
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t('comida.issue.send')}
        variant="solid"
        block
        loading={send.busy}
        onPress={refundCents ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}

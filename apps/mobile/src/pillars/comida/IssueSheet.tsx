import {
  AUTO_REFUND_MAX_CENTS,
  CLAIM_REVIEW_HOURS,
  ISSUE_REASONS,
  ISSUE_TEXT_MAX,
  type IssueReason,
  type Order,
} from '@lumen/contracts';
import { Button, Checkbox, Sheet, StatusText, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { unlessSettled } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { Choice } from '@/shell/Choice';
import { SectionTitle } from '@/shell/ListSection';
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
    await unlessSettled(
      comidaApi.reportOrder(order.id, { reason, items: whole ? [] : items, text }),
    );
    onDone();
  });
  return (
    <Sheet visible title={t('comida.issue.open')} onClose={onClose} busy={send.busy}>
      <Choice
        wrap
        title={t('comida.issue.title')}
        options={ISSUE_REASONS}
        value={reason}
        label={(item) => t(issueReasonKey(item, order.mode))}
        onChange={setReason}
      />
      {whole ? null : (
        <View style={{ gap: space[1] }}>
          <SectionTitle>{t('comida.issue.items')}</SectionTitle>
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
        help={t('comida.issue.textHelp')}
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
      <StatusText message={send.error} />
      <Button
        label={t(refundCents ? 'comida.issue.send' : 'comida.issue.pickItems')}
        variant="solid"
        block
        loading={send.busy}
        onPress={refundCents ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}

import { RETURN_TEXT_MAX, type ShopOrder } from '@lumen/contracts';
import { Button, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';

/** Pedir la devolución: el motivo es opcional, la ley no lo exige (CUM-09). */
function ReturnSheet({
  order,
  onDone,
  onClose,
}: {
  order: ShopOrder;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [text, setText] = useState('');
  const send = useAction(async () => {
    await tiendaApi.askReturn(order.id, text);
    await onDone();
  });
  return (
    <Sheet visible title={t('tienda.returnTitle')} onClose={onClose}>
      <Text tone="inkMuted">
        {t('tienda.returnSteps', { shop: order.shopName, amount: euros(order.totalCents) })}
      </Text>
      <TextField
        label={t('tienda.returnReason')}
        help={t('common.optional')}
        value={text}
        onChangeText={setText}
        maxLength={RETURN_TEXT_MAX}
        multiline
      />
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
      <Button
        label={t('tienda.returnSend')}
        block
        loading={send.busy}
        onPress={() => void send.run()}
      />
    </Sheet>
  );
}

/** «Ya lo tengo»: desde ese momento corre el plazo de devolución. */
export function ReceivedButton({
  orderId,
  onDone,
}: {
  orderId: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const receive = useAction(async () => {
    await tiendaApi.receive(orderId);
    await onDone();
  });
  return (
    <View style={{ gap: space[2] }}>
      {receive.error ? <Text tone="danger">{receive.error}</Text> : null}
      <Button
        label={t('tienda.received')}
        block
        loading={receive.busy}
        onPress={() => void receive.run()}
      />
    </View>
  );
}

/** Lo que se puede hacer con un pedido según cómo vaya: cancelarlo o devolverlo. */
export function OrderActions({ order, onDone }: { order: ShopOrder; onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  const [sheet, setSheet] = useState<'cancel' | 'return' | null>(null);
  const close = () => setSheet(null);
  const done = async () => {
    close();
    await onDone();
  };
  const open = (label: string, next: 'cancel' | 'return') => (
    <Button label={t(label)} variant="secondary" block onPress={() => setSheet(next)} />
  );
  return (
    <>
      {order.status === 'preparando' ? open('tienda.cancel', 'cancel') : null}
      {order.returnUntil ? (
        <View style={{ gap: space[2] }}>
          {open('tienda.return', 'return')}
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('tienda.returnUntil', { date: day(order.returnUntil) })}
          </Text>
        </View>
      ) : null}
      {sheet === 'cancel' ? (
        <ConfirmSheet
          title={t('tienda.cancel')}
          text={t('tienda.cancelText', { amount: euros(order.totalCents) })}
          danger
          cancelLabel={t('tienda.keepOrder')}
          onClose={close}
          onConfirm={async () => {
            await tiendaApi.cancel(order.id);
            await done();
          }}
        />
      ) : null}
      {sheet === 'return' ? <ReturnSheet order={order} onDone={done} onClose={close} /> : null}
    </>
  );
}

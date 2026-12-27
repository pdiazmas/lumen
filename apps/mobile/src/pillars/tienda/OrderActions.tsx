import { RETURN_TEXT_MAX, TRACKING_MAX, type ShopOrder } from '@lumen/contracts';
import { Button, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useFormatDate } from '@/shell/useFormatDate';
import { tiendaApi } from './api';
import { TextSheet } from './TextSheet';

interface Props {
  order: ShopOrder;
  /** El pedido tal como lo ha dejado el servidor. */
  onChanged: (order: ShopOrder) => void;
}

/** «Ya lo tengo»: desde ese momento corre el plazo de devolución. */
export function ReceivedButton({ order, onChanged }: Props) {
  const { t } = useTranslation();
  const receive = useAction(async () => onChanged(await tiendaApi.receive(order.id)));
  return (
    <View style={{ gap: space[2] }}>
      <StatusText message={receive.error} />
      <Button
        label={t('tienda.received')}
        block
        loading={receive.busy}
        onPress={() => void receive.run()}
      />
    </View>
  );
}

type Step = 'cancel' | 'claim' | 'return' | 'sent' | 'keep';

/** Lo que quien compró puede hacer con el pedido según cómo vaya. */
function stepsOf({ status, canClaim, returnUntil, returnSentAt, disputeText }: ShopOrder): Step[] {
  if (status === 'preparando') return ['cancel'];
  if (status === 'devolucion' && !returnSentAt && !disputeText) return ['sent', 'keep'];
  return [...(canClaim ? ['claim' as const] : []), ...(returnUntil ? ['return' as const] : [])];
}

/** Cancelar, reclamar o devolver un pedido (TIE-04, CUM-09). */
export function OrderActions({ order, onChanged }: Props) {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  const [step, setStep] = useState<Step | null>(null);
  const [text, setText] = useState('');
  const { id, shopName: shop, returnUntil } = order;
  const values = { shop, amount: euros(order.totalCents) };
  const close = () => setStep(null);
  const done = async (next: Promise<ShopOrder>) => {
    onChanged(await next);
    setText('');
    close();
  };
  const field = { value: text, onChange: setText, onClose: close };
  return (
    <>
      <View style={{ gap: space[2] }}>
        {stepsOf(order).map((item) => (
          <Button
            key={item}
            label={t(`tienda.${item}`)}
            variant="secondary"
            block
            onPress={() => setStep(item)}
          />
        ))}
        {returnUntil ? (
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('tienda.returnUntil', { date: day(returnUntil) })}
          </Text>
        ) : null}
      </View>
      {step === 'cancel' || step === 'keep' ? (
        <ConfirmSheet
          title={t(`tienda.${step}`)}
          text={t(`tienda.${step}Text`, values)}
          cancelLabel={t(`tienda.${step}No`)}
          danger={step === 'cancel'}
          onClose={close}
          onConfirm={() => done(tiendaApi[step](id))}
        />
      ) : null}
      {step === 'claim' ? (
        <TextSheet
          {...field}
          title={t('tienda.claim')}
          text={t('tienda.claimText', values)}
          label={t('tienda.whatHappened')}
          max={RETURN_TEXT_MAX}
          sendLabel={t('tienda.claimSend')}
          onSend={(typed) => done(tiendaApi.claim(id, typed))}
        />
      ) : null}
      {step === 'return' ? (
        <TextSheet
          {...field}
          title={t('tienda.returnTitle')}
          text={t('tienda.returnSteps', values)}
          label={t('tienda.whatHappened')}
          max={RETURN_TEXT_MAX}
          sendLabel={t('tienda.returnSend')}
          onSend={(typed) => done(tiendaApi.askReturn(id, typed))}
        />
      ) : null}
      {step === 'sent' ? (
        <TextSheet
          {...field}
          title={t('tienda.sent')}
          text={t('tienda.sentText', values)}
          label={t('tienda.tracking')}
          max={TRACKING_MAX}
          line
          sendLabel={t('tienda.sentSend')}
          onSend={(typed) => done(tiendaApi.sendReturn(id, typed))}
        />
      ) : null}
    </>
  );
}

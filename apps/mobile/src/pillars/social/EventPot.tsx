import type { SocialEvent } from '@lumen/contracts';
import { Button, Card, KeyValue, PaymentSheet, Sheet, Text, TextField } from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { euroCents } from '@/shell/euroCents';
import { haptic } from '@/shell/haptics';
import { eventsApi } from './eventsApi';
import { nameOf } from './profileName';

/**
 * Bote común de un evento (SOC-22): lo reunido, lo que has puesto y, si te han invitado, poner más.
 * El dinero va de tu Cartera a la de quien organiza y se confirma siempre en la hoja de pago.
 */
export function EventPot({
  event,
  onChanged,
}: {
  event: SocialEvent;
  onChanged: (event: SocialEvent) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [step, setStep] = useState<'amount' | 'pay' | null>(null);
  const [amount, setAmount] = useState('');
  const cents = euroCents(amount);
  // La clave de la operación nace al abrir la hoja de pago y se repite en los reintentos.
  const key = useRef<string | null>(null);
  const pay = useAction(async () => {
    const updated = await eventsApi.contribute(event.id, {
      amountCents: cents!,
      idempotencyKey: key.current!,
    });
    haptic.success();
    key.current = null;
    setAmount('');
    setStep(null);
    onChanged(updated);
  });
  if (!event.pot) return null;
  const canPay = !event.hosting && !event.cancelled;
  return (
    <Card title={t('social.events.pot')}>
      <KeyValue label={t('social.events.potTotal')} value={euros(event.pot.totalCents)} />
      {event.hosting ? (
        <Text tone="inkMuted">{t('social.events.potHost')}</Text>
      ) : (
        <KeyValue label={t('social.events.potMine')} value={euros(event.pot.mineCents)} />
      )}
      {canPay ? (
        <Button
          label={t('social.events.potAdd')}
          variant="secondary"
          onPress={() => setStep('amount')}
        />
      ) : null}
      <Sheet
        visible={step === 'amount'}
        title={t('social.events.potAdd')}
        onClose={() => setStep(null)}
      >
        <TextField
          label={t('social.events.potAmount')}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          maxLength={8}
        />
        <Button
          label={t('common.continue')}
          block
          onPress={
            cents
              ? () => {
                  key.current ??= randomUUID();
                  setStep('pay');
                }
              : undefined
          }
        />
      </Sheet>
      <PaymentSheet
        visible={step === 'pay'}
        title={t('social.events.potPayTitle')}
        amount={euros(cents ?? 0)}
        details={[
          { label: t('social.events.potTo'), value: nameOf(event.host) },
          { label: t('social.events.potFor'), value: event.title },
          { label: t('social.events.potFrom'), value: t('social.events.wallet') },
        ]}
        confirmLabel={t('social.events.potConfirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void pay.run()}
        onClose={() => setStep(null)}
        loading={pay.busy}
        error={pay.error}
      />
    </Card>
  );
}

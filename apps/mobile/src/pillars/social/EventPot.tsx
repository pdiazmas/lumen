import type { SocialEvent } from '@lumen/contracts';
import { Button, Card, KeyValue, PaymentSheet, Sheet, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PAYMENT_ERRORS } from '@/purchases/errors';
import { useEuros } from '@/purchases/useEuros';
import { usePayButton } from '@/purchases/usePayButton';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { euroCents } from '@/shell/euroCents';
import { haptic } from '@/shell/haptics';
import { eventsApi } from './eventsApi';
import { nameOf } from './profileName';

const POT_ERRORS = { ...PAYMENT_ERRORS, CONFLICT: 'social.events.potClosed' };

/**
 * Bote común de un evento (SOC-22): lo reunido, lo que has puesto y, si te han invitado, poner más.
 * El dinero va de tu Cartera a la de quien organiza y se confirma siempre en la hoja de pago.
 */
export function EventPot({
  event,
  open,
  onChanged,
}: {
  event: SocialEvent;
  /** Ni cancelado ni empezado: aún se puede aportar. */
  open: boolean;
  onChanged: (event: SocialEvent) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [step, setStep] = useState<'amount' | 'pay' | null>(null);
  const [amount, setAmount] = useState('');
  const cents = euroCents(amount);
  const pay = useMoneyAction(
    'bote',
    async (part: { eventId: string; amountCents: number }, idempotencyKey) => {
      const { amountCents } = part;
      const updated = await eventsApi.contribute(part.eventId, { amountCents, idempotencyKey });
      haptic.success();
      setAmount('');
      setStep(null);
      onChanged(updated);
    },
    POT_ERRORS,
  );
  const payButton = usePayButton(pay, {
    label: t('social.events.potConfirm'),
    onPay: () => void pay.run({ eventId: event.id, amountCents: cents! }),
    onClose: () => setStep(null),
  });
  if (!event.pot) return null;
  const canPay = !event.hosting && open;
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
                  pay.reset();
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
        {...payButton}
        cancelLabel={t('common.cancel')}
      />
    </Card>
  );
}

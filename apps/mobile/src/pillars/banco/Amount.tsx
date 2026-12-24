import type { Movement, MoneyRequest } from '@lumen/contracts';
import { CONCEPT_MAX } from '@lumen/contracts';
import { Avatar, Button, EmptyState, ListItem, Text, TextField } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';
import { newOperationKey, parseAmount } from './money';
import { useBalance } from './useBalance';
import { personName } from './useMovementText';

/**
 * Importe y concepto para enviar o pedir dinero a una persona (m-ban-importe, m-ban-confirmar,
 * m-ban-enviado; BAN-09). Enviar pasa siempre por la hoja de pago, que avisa si es la primera vez
 * que se paga a esa persona. Pedir no mueve dinero: la otra persona decide.
 */
export default function Amount() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { spoken } = useBalance();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const { para, modo } = useLocalSearchParams<{ para: string; modo?: string }>();
  const asking = modo === 'pedir';
  const load = useCallback(
    async () => ({ payee: await bancoApi.payee(para), status: await bancoApi.status() }),
    [para],
  );
  const { data, failed, missing } = useResource(load);
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState<Movement | null>(null);
  const [asked, setAsked] = useState<MoneyRequest | null>(null);
  // Una clave por pago: si la red falla y se reintenta, no se paga dos veces.
  const key = useRef(newOperationKey());
  const cents = parseAmount(amount);
  const body = { amountCents: cents ?? 0, concept: concept.trim() };
  const pay = useAction(
    async () => {
      setSent(await bancoApi.pay({ ...body, to: para, idempotencyKey: key.current }));
      setConfirming(false);
    },
    { NOT_FOUND: 'banco.payeeGone' },
  );
  const ask = useAction(async () => setAsked(await bancoApi.ask({ ...body, from: para })), {
    NOT_FOUND: 'banco.payeeGone',
    RATE_LIMITED: 'banco.tooManyRequests',
  });

  if (failed || !data) {
    return (
      <Screen header={<ScreenHeader title={t('banco.sendTitle')} leading={<BackButton />} />}>
        {missing ? (
          // La otra persona no tiene cuenta de Banco (AUD-04): se dice, en vez de «no encontrado».
          <EmptyState
            icon="banco"
            title={t('banco.payeeNoBank')}
            text={t('banco.payeeNoBankText')}
          />
        ) : failed ? (
          <EmptyState icon="sin-conexion" title={t('banco.loadFailed')} />
        ) : null}
      </Screen>
    );
  }
  const { person, firstTime } = data.payee;
  const name = personName(person);
  const first = name.split(' ')[0]!;
  if (sent) {
    return (
      <Done
        title={t('banco.sentTitle')}
        headline={t('banco.sentHeadline', { amount: euros(-sent.amountCents), name: first })}
        text={t('banco.sentText')}
      >
        <Details
          rows={[
            { label: t('banco.date'), value: date(sent.at) },
            ...(sent.concept ? [{ label: t('banco.concept'), value: sent.concept }] : []),
            { label: t('banco.reference'), value: sent.reference },
          ]}
        />
      </Done>
    );
  }
  if (asked) {
    return (
      <Done
        title={t('banco.requestedTitle')}
        headline={t('banco.requestedHeadline', { amount: euros(asked.amountCents), name: first })}
        text={t('banco.requestedText')}
      />
    );
  }
  const balance = data.status.account?.balanceCents ?? 0;
  // El saldo se comprueba al escribir: no hace falta llegar a confirmar para saberlo.
  const short = !asking && cents !== null && cents > balance;
  const onContinue = asking ? () => void ask.run() : () => setConfirming(true);
  return (
    <Screen
      header={
        <ScreenHeader
          title={t(asking ? 'banco.requestFrom' : 'banco.sendTo', { name: first })}
          leading={<BackButton />}
        />
      }
      footer={
        <Button
          label={t(asking ? 'banco.sendRequest' : 'banco.continue')}
          block
          loading={ask.busy}
          onPress={cents && !short ? onContinue : undefined}
        />
      }
    >
      <ListItem
        leading={<Avatar name={name} verified={person.verified} />}
        title={name}
        subtitle={`@${person.username} · ${t(person.verified ? 'banco.verifiedPerson' : 'banco.unverifiedPerson')}`}
        last
      />
      <AmountField
        help={asking ? t('banco.amountHelp') : t('banco.available', { amount: spoken(balance) })}
        error={short ? t('banco.noFunds') : undefined}
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          key.current = newOperationKey();
        }}
        autoFocus
      />
      <TextField
        label={t('banco.concept')}
        value={concept}
        onChangeText={setConcept}
        maxLength={CONCEPT_MAX}
      />
      {ask.error ? <Text tone="danger">{ask.error}</Text> : null}
      <AccountPaymentSheet
        visible={confirming}
        title={t('banco.confirmPayment')}
        amountCents={cents}
        balanceCents={balance}
        details={[
          {
            label: t('banco.to'),
            value: `${name} · ${t(person.verified ? 'banco.verifiedPerson' : 'banco.unverifiedPerson')}`,
          },
          ...(body.concept ? [{ label: t('banco.concept'), value: body.concept }] : []),
        ]}
        note={t(firstTime ? 'banco.firstTime' : 'banco.cannotCancel')}
        pay={pay}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}

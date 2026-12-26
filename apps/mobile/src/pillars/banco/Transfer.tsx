import {
  BENEFICIARY_NAME_MAX,
  CONCEPT_MAX,
  IbanSchema,
  SepaTransferCreateSchema,
  type Movement,
  type SepaTransferCreate,
  type TransferCheckResult,
} from '@lumen/contracts';
import { Button, ListItem, Switch, TextField } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';
import { formatIban, maskIban, parseAmount } from './money';
import { useBalance } from './useBalance';
import { useMoneyAction } from '@/purchases/useMoneyAction';

const UNCHECKED: TransferCheckResult = { name: 'sin-comprobar', availableOn: null };

/**
 * Transferencia a un IBAN (m-ban-transferir, BAN-10): beneficiario, IBAN, importe y concepto. Pasa
 * siempre por la hoja de pago, que repite a quién va y por cuánto antes de enviar. Antes se comprueba
 * si el nombre es el del titular y si ya se puede transferir a ese banco.
 */
export default function Transfer() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { spoken } = useBalance();
  const closed = useSession((s) => s.account?.status === 'closed');
  const { importe } = useLocalSearchParams<{ importe?: string }>();
  const load = useCallback(
    async () => ({
      // Con la cuenta cerrada no se ven, pero se puede sacar el dinero escribiendo el IBAN.
      saved: closed ? [] : (await bancoApi.beneficiaries()).beneficiaries,
      balance: (await bancoApi.status()).account?.balanceCents ?? 0,
    }),
    [closed],
  );
  const { data, failed, reload } = useResource(load);
  const [beneficiary, setBeneficiary] = useState('');
  const [iban, setIban] = useState('');
  // El IBAN se corrige al salir del campo: mientras se escribe siempre estaría «mal».
  const [ibanDone, setIbanDone] = useState(false);
  const [amount, setAmount] = useState(importe ?? '');
  const [concept, setConcept] = useState('');
  const [instant, setInstant] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState<Movement | null>(null);
  const [checked, setChecked] = useState(UNCHECKED);
  const date = useFormatDate({ dateStyle: 'long', timeZone: 'UTC' });
  /** A quién va lo escrito ahora mismo: una comprobación que llega tarde no vale para otro destino. */
  const written = useRef('');
  /** Otro destino: lo comprobado del anterior ya no vale. */
  const changeTo = (to: { iban?: string; beneficiary?: string }) => {
    if (to.iban !== undefined) setIban(to.iban);
    if (to.beneficiary !== undefined) setBeneficiary(to.beneficiary);
    setChecked(UNCHECKED);
    written.current = '';
  };
  const cents = parseAmount(amount);
  // Hasta saber el saldo no se dice ni que hay ni que falta dinero.
  const short = !!data && cents !== null && cents > data.balance;
  const ibanWrong = ibanDone && !!iban.trim() && !IbanSchema.safeParse(iban).success;
  const body = SepaTransferCreateSchema.omit({ idempotencyKey: true }).safeParse({
    iban,
    beneficiary,
    amountCents: cents ?? 0,
    concept,
    instant,
  });
  const send = useMoneyAction(
    'transferencia',
    async (transfer: Omit<SepaTransferCreate, 'idempotencyKey'>, idempotencyKey) => {
      const movement = await bancoApi.transfer({ ...transfer, idempotencyKey });
      setSent(movement);
      setConfirming(false);
      return movement;
    },
    {
      FORBIDDEN: 'banco.cashOut.onlyOut',
      NOT_FOUND: 'banco.payeeGone',
      VALIDATION_FAILED: 'banco.transferSelf',
    },
  );
  const review = useAction(async () => {
    if (!body.success) return;
    const to = JSON.stringify([body.data.iban, body.data.beneficiary]);
    written.current = to;
    // Si no se puede comprobar, se sigue: la transferencia tiene sus propias reglas.
    const result = await bancoApi
      .checkTransfer({ iban: body.data.iban, beneficiary: body.data.beneficiary })
      .catch(() => UNCHECKED);
    if (written.current !== to) return;
    setChecked(result);
    setConfirming(!result.availableOn);
  });
  const ibanError = ibanWrong
    ? t('banco.ibanWrong')
    : checked.availableOn
      ? t('banco.transferFrom', { date: date(`${checked.availableOn}T12:00:00Z`) })
      : undefined;
  if (sent) {
    return (
      <Done
        title={t('banco.transferSent')}
        headline={t('banco.transferHeadline', {
          amount: euros(-sent.amountCents),
          name: sent.concept,
        })}
        text={t(instant ? 'banco.transferInstantText' : 'banco.transferOrdinaryText')}
        repeated={send.repeated && { at: sent.at, onAgain: () => setSent(null) }}
      >
        <Details rows={[{ label: t('banco.reference'), value: sent.reference }]} />
      </Done>
    );
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('banco.transferTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('banco.continue')}
          block
          loading={review.busy}
          onPress={
            body.success && data && !short && !checked.availableOn
              ? () => void review.run()
              : undefined
          }
        />
      }
    >
      {data?.saved.length ? (
        <ListSection title={t('banco.beneficiaries')}>
          <View>
            {data.saved.map((item, i) => (
              <ListItem
                key={item.iban}
                icon="perfil"
                title={item.name}
                subtitle={maskIban(item.iban)}
                accessibilityLabel={`${item.name}. ${t('banco.ibanEnding', { last: item.iban.slice(-4) })}`}
                last={i === data.saved.length - 1}
                onPress={() => changeTo({ beneficiary: item.name, iban: formatIban(item.iban) })}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      <AmountField
        help={data ? t('banco.available', { amount: spoken(data.balance) }) : undefined}
        error={short ? t('banco.noFunds') : undefined}
        value={amount}
        onChangeText={setAmount}
      />
      <TextField
        label={t('banco.beneficiary')}
        value={beneficiary}
        onChangeText={(text) => changeTo({ beneficiary: text })}
        maxLength={BENEFICIARY_NAME_MAX}
        autoComplete="name"
      />
      <TextField
        label={t('banco.iban')}
        help={t('banco.ibanHelp')}
        error={ibanError}
        onBlur={() => setIbanDone(true)}
        value={iban}
        onChangeText={(text) => {
          setIbanDone(false);
          changeTo({ iban: text });
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={42}
      />
      <TextField
        label={t('banco.concept')}
        value={concept}
        onChangeText={setConcept}
        maxLength={CONCEPT_MAX}
      />
      <Switch
        label={t('banco.instant')}
        description={t('banco.instantText')}
        value={instant}
        onChange={setInstant}
        last
      />
      <AccountPaymentSheet
        visible={confirming}
        title={t('banco.confirmTransfer')}
        amountCents={cents}
        balanceCents={data?.balance ?? 0}
        details={[
          { label: t('banco.to'), value: beneficiary.trim() },
          { label: t('banco.iban'), value: formatIban(iban.toUpperCase()) },
          ...(concept.trim() ? [{ label: t('banco.concept'), value: concept.trim() }] : []),
        ]}
        note={t(checked.name === 'no-coincide' ? 'banco.nameMismatch' : 'banco.transferNote')}
        pay={{ ...send, run: async () => (body.success ? send.run(body.data) : undefined) }}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}

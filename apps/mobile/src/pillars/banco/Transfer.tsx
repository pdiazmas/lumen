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
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';
import { formatIban, maskIban, parseAmount } from './money';
import { useBalance } from './useBalance';
import { useMoneyAction } from './useMoneyAction';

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
  const load = useCallback(
    async () => ({
      saved: (await bancoApi.beneficiaries()).beneficiaries,
      balance: (await bancoApi.status()).account?.balanceCents ?? 0,
    }),
    [],
  );
  const { data, failed, reload } = useResource(load);
  const [beneficiary, setBeneficiary] = useState('');
  const [iban, setIban] = useState('');
  // El IBAN se corrige al salir del campo: mientras se escribe siempre estaría «mal».
  const [ibanDone, setIbanDone] = useState(false);
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [instant, setInstant] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState<Movement | null>(null);
  const [checked, setChecked] = useState(UNCHECKED);
  const date = useFormatDate({ dateStyle: 'long', timeZone: 'UTC' });
  /** Otro IBAN: lo comprobado del anterior ya no vale. */
  const changeIban = (text: string) => {
    setIban(text);
    setChecked(UNCHECKED);
  };
  const cents = parseAmount(amount);
  const balance = data?.balance ?? 0;
  const short = cents !== null && cents > balance;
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
      setSent(await bancoApi.transfer({ ...transfer, idempotencyKey }));
      setConfirming(false);
    },
    { NOT_FOUND: 'banco.payeeGone', VALIDATION_FAILED: 'banco.transferSelf' },
  );
  const review = useAction(async () => {
    if (!body.success) return;
    // Si no se puede comprobar, se sigue: la transferencia tiene sus propias reglas.
    const result = await bancoApi
      .checkTransfer({ iban: body.data.iban, beneficiary: body.data.beneficiary })
      .catch(() => UNCHECKED);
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
            body.success && !short && !checked.availableOn ? () => void review.run() : undefined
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
                onPress={() => {
                  setBeneficiary(item.name);
                  changeIban(formatIban(item.iban));
                }}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      <AmountField
        help={t('banco.available', { amount: spoken(balance) })}
        error={short ? t('banco.noFunds') : undefined}
        value={amount}
        onChangeText={setAmount}
      />
      <TextField
        label={t('banco.beneficiary')}
        value={beneficiary}
        onChangeText={setBeneficiary}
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
          changeIban(text);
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
        balanceCents={balance}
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

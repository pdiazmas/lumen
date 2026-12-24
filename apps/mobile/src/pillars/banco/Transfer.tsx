import {
  BENEFICIARY_NAME_MAX,
  CONCEPT_MAX,
  IbanSchema,
  SepaTransferCreateSchema,
  type Movement,
} from '@lumen/contracts';
import { Button, ListItem, Switch, TextField } from '@lumen/ui';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';
import { formatIban, maskIban, newOperationKey, parseAmount } from './money';
import { useBalance } from './useBalance';

/**
 * Transferencia a un IBAN (m-ban-transferir, BAN-10): beneficiario, IBAN, importe y concepto. Pasa
 * siempre por la hoja de pago, que repite a quién va y por cuánto antes de enviar.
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
  // Una clave por transferencia: cambiar cualquier dato la renueva; reintentar, no.
  const key = useRef(newOperationKey());
  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    key.current = newOperationKey();
  };
  const cents = parseAmount(amount);
  const balance = data?.balance ?? 0;
  const short = cents !== null && cents > balance;
  const ibanWrong = ibanDone && !!iban.trim() && !IbanSchema.safeParse(iban).success;
  const body = SepaTransferCreateSchema.safeParse({
    iban,
    beneficiary,
    amountCents: cents ?? 0,
    concept,
    instant,
    idempotencyKey: key.current,
  });
  const send = useAction(
    async () => {
      if (!body.success) return;
      setSent(await bancoApi.transfer(body.data));
      setConfirming(false);
    },
    { NOT_FOUND: 'banco.payeeGone', VALIDATION_FAILED: 'banco.transferSelf' },
  );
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
          onPress={body.success && !short ? () => setConfirming(true) : undefined}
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
                  edit(setBeneficiary)(item.name);
                  setIban(formatIban(item.iban));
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
        onChangeText={edit(setAmount)}
      />
      <TextField
        label={t('banco.beneficiary')}
        value={beneficiary}
        onChangeText={edit(setBeneficiary)}
        maxLength={BENEFICIARY_NAME_MAX}
        autoComplete="name"
      />
      <TextField
        label={t('banco.iban')}
        help={t('banco.ibanHelp')}
        error={ibanWrong ? t('banco.ibanWrong') : undefined}
        onBlur={() => setIbanDone(true)}
        value={iban}
        onChangeText={(text) => {
          setIbanDone(false);
          edit(setIban)(text);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={42}
      />
      <TextField
        label={t('banco.concept')}
        value={concept}
        onChangeText={edit(setConcept)}
        maxLength={CONCEPT_MAX}
      />
      <Switch
        label={t('banco.instant')}
        description={t('banco.instantText')}
        value={instant}
        onChange={(value) => {
          setInstant(value);
          key.current = newOperationKey();
        }}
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
        note={t('banco.transferNote')}
        pay={send}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}

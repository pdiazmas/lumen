import {
  CONCEPT_MAX,
  SCHEDULE_AHEAD_DAYS,
  SCHEDULE_PERIODS,
  ScheduledPaymentCreateSchema,
  type ScheduledPaymentCreate,
  type SchedulePeriod,
} from '@lumen/contracts';
import { announce, Avatar, Button, ListItem, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { isoDay, maskDay } from '@/shell/masks';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { bankDayFromToday, parseAmount } from './money';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { personName } from './useMovementText';

/** El primer pago, de mañana en adelante y como mucho dentro de un año; un 31 de febrero no existe. */
function canStartOn(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return false;
  return day > bankDayFromToday(0) && day <= bankDayFromToday(SCHEDULE_AHEAD_DAYS);
}

/**
 * Programar un pago a una persona (BAN-40): importe, cada cuánto y desde qué día. Se confirma en
 * la hoja de pago, como cualquier pago; el dinero sale el día que toca, si hay saldo.
 */
export default function SchedulePayment() {
  const { t } = useTranslation();
  const { para } = useLocalSearchParams<{ para: string }>();
  const { data, failed, missing, reload } = useResource(
    useCallback(
      async () => ({ payee: await bancoApi.payee(para), status: await bancoApi.status() }),
      [para],
    ),
  );
  // En letra: «09/01» no se lee igual en todas partes.
  const longDate = useFormatDate({ dateStyle: 'full', timeZone: 'UTC' });
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [every, setEvery] = useState<SchedulePeriod>('mensual');
  const [startsOn, setStartsOn] = useState('');
  const [confirming, setConfirming] = useState(false);
  const body = ScheduledPaymentCreateSchema.safeParse({
    to: para,
    amountCents: parseAmount(amount),
    concept,
    every,
    startsOn: isoDay(startsOn),
  });
  const day = isoDay(startsOn);
  const dayWrong = !!day && !canStartOn(day);
  const ready = body.success && !dayWrong;
  const save = useMoneyAction(
    'programado',
    async (payment: ScheduledPaymentCreate, idempotencyKey) => {
      await bancoApi.schedule({ ...payment, idempotencyKey });
      announce(t('banco.said.scheduled'));
      router.dismissTo('/banco/programados');
    },
    { CONFLICT: 'banco.scheduled.tooMany', NOT_FOUND: 'banco.payeeGone' },
  );
  const header = <ScreenHeader title={t('banco.scheduled.add')} leading={<BackButton />} />;
  if (failed || !data) {
    return (
      <Screen header={header} onRefresh={reload} failed={failed} missing={missing}>
        {null}
      </Screen>
    );
  }
  const { person } = data.payee;
  const name = personName(person);
  return (
    <Screen
      header={header}
      footer={
        <Button
          label={t('banco.continue')}
          block
          onPress={ready ? () => setConfirming(true) : undefined}
        />
      }
    >
      <ListItem
        leading={<Avatar name={name} verified={person.verified} />}
        title={name}
        subtitle={`@${person.username}`}
        last
      />
      <AmountField value={amount} onChangeText={setAmount} autoFocus />
      <Choice
        title={t('banco.scheduled.howOften')}
        options={SCHEDULE_PERIODS}
        value={every}
        label={(item) => t(`banco.scheduled.every.${item}`)}
        wrap
        onChange={setEvery}
      />
      <TextField
        label={t('banco.scheduled.startsOn')}
        help={t('banco.scheduled.startsHelp')}
        error={dayWrong ? t('banco.scheduled.startsWrong') : undefined}
        value={startsOn}
        onChangeText={(text) => setStartsOn(maskDay(text))}
        keyboardType="number-pad"
        maxLength={10}
      />
      <TextField
        label={t('banco.concept')}
        value={concept}
        onChangeText={setConcept}
        maxLength={CONCEPT_MAX}
      />
      <AccountPaymentSheet
        visible={confirming}
        title={t('banco.scheduled.confirm', { name })}
        amountCents={body.success ? body.data.amountCents : null}
        balanceCents={data.status.account?.balanceCents ?? 0}
        details={[
          { label: t('banco.to'), value: name },
          { label: t('banco.scheduled.howOften'), value: t(`banco.scheduled.every.${every}`) },
          {
            label: t('banco.scheduled.startsOn'),
            value: ready ? longDate(`${day}T12:00:00Z`) : '',
          },
        ]}
        note={t('banco.scheduled.note')}
        later
        pay={{ ...save, run: async () => (body.success ? save.run(body.data) : undefined) }}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}

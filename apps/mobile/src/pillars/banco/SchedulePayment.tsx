import {
  CONCEPT_MAX,
  SCHEDULE_PERIODS,
  ScheduledPaymentCreateSchema,
  type SchedulePeriod,
} from '@lumen/contracts';
import { Avatar, Button, EmptyState, ListItem, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { isoDay, maskDay } from '@/shell/masks';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountPaymentSheet } from './AccountPaymentSheet';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { parseAmount } from './money';
import { personName } from './useMovementText';

/**
 * Programar un pago a una persona (BAN-40): importe, cada cuánto y desde qué día. Se confirma en
 * la hoja de pago, como cualquier pago; el dinero sale el día que toca, si hay saldo.
 */
export default function SchedulePayment() {
  const { t } = useTranslation();
  const { para } = useLocalSearchParams<{ para: string }>();
  const { data, failed } = useResource(
    useCallback(
      async () => ({ payee: await bancoApi.payee(para), status: await bancoApi.status() }),
      [para],
    ),
  );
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
  const save = useAction(async () => {
    if (!body.success) return;
    await bancoApi.schedule(body.data);
    router.dismissTo('/banco/programados');
  });
  const header = <ScreenHeader title={t('banco.scheduled.add')} leading={<BackButton />} />;
  if (failed || !data) {
    return (
      <Screen header={header}>
        {failed ? <EmptyState icon="sin-conexion" title={t('banco.loadFailed')} /> : null}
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
          onPress={body.success ? () => setConfirming(true) : undefined}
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
        onChange={setEvery}
      />
      <TextField
        label={t('banco.scheduled.startsOn')}
        help={t('banco.scheduled.startsHelp')}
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
          { label: t('banco.scheduled.startsOn'), value: startsOn },
        ]}
        note={t('banco.scheduled.note')}
        pay={save}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  );
}

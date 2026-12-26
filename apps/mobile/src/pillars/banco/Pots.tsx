import { MONEY_MAX_CENTS, POT_NAME_MAX, type Pot, type PotCreate } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Sheet, Text, TextField, space, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountGate } from './AccountGate';
import { bancoApi } from './api';
import { isWrongAmount, parseAmount } from './money';
import { useBalance } from './useBalance';
import { useMoneyAction } from '@/purchases/useMoneyAction';

/** Texto bajo el nombre de una hucha: lo que lleva hacia su objetivo, si lo tiene. */
export function usePotProgress() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { hidden } = useBalance();
  return (pot: Pot) => {
    if (!pot.goalCents) return t('banco.noGoal');
    const goal = euros(pot.goalCents);
    // «Oculto de 900 €» no se entiende: con el saldo tapado queda el objetivo.
    return hidden
      ? t('banco.potGoalOnly', { goal })
      : t('banco.potProgress', { saved: euros(pot.balanceCents), goal });
  };
}

function NewPot({ onCreated, onClose }: { onCreated: (pot: Pot) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const goalCents = parseAmount(goal);
  const goalOk = !goal.trim() || goalCents !== null;
  const create = useMoneyAction(
    'hucha',
    async (pot: PotCreate, idempotencyKey) =>
      onCreated(await bancoApi.createPot({ ...pot, idempotencyKey })),
    { CONFLICT: 'banco.tooManyPots' },
  );
  const submit = () =>
    void create.run({ name: name.trim(), goalCents: goal.trim() ? goalCents : null });
  return (
    <Sheet visible title={t('banco.newPot')} onClose={onClose} busy={create.busy}>
      <TextField
        label={t('banco.potName')}
        value={name}
        onChangeText={setName}
        maxLength={POT_NAME_MAX}
      />
      <TextField
        label={t('banco.potGoal')}
        help={t('banco.amountHelp')}
        error={
          isWrongAmount(goal)
            ? t('banco.amountRange', { min: euros(1), max: euros(MONEY_MAX_CENTS) })
            : undefined
        }
        value={goal}
        onChangeText={setGoal}
        keyboardType="decimal-pad"
        maxLength={9}
      />
      <StatusText message={create.error} />
      <Button
        label={t('banco.createPot')}
        block
        loading={create.busy}
        onPress={name.trim() && goalOk ? submit : undefined}
      />
    </Sheet>
  );
}

/** Huchas (m-ban-huchas, BAN-13): lo ahorrado y cada hucha con su objetivo. */
export default function Pots() {
  const { t } = useTranslation();
  const balance = useBalance();
  const progress = usePotProgress();
  const { data, failed, missing, reload } = useFocusedResource(bancoApi.pots);
  const [creating, setCreating] = useState(false);
  const open = (pot: Pot) => router.push({ pathname: '/banco/hucha/[id]', params: { id: pot.id } });
  if (missing) return <AccountGate onOpened={() => void reload()} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.pots')} leading={<BackButton />} />}
      footer={
        <Button label={t('banco.newPot')} icon="anadir" block onPress={() => setCreating(true)} />
      }
    >
      {data ? (
        <View style={{ gap: space[1] }}>
          <Text variant="bodySm" tone="inkMuted">
            {t('banco.saved')}
          </Text>
          <Text
            variant="amountXl"
            accessibilityRole="header"
            accessibilityLabel={balance.spoken(data.totalCents)}
          >
            {balance.shown(data.totalCents)}
          </Text>
        </View>
      ) : null}
      {data && !data.pots.length ? (
        <EmptyState icon="hucha" title={t('banco.noPots')} text={t('banco.noPotsText')} />
      ) : null}
      <View>
        {data?.pots.map((pot, i) => (
          <ListItem
            key={pot.id}
            icon="hucha"
            title={pot.name}
            subtitle={progress(pot)}
            amount={balance.spoken(pot.balanceCents)}
            last={i === data.pots.length - 1}
            onPress={() => open(pot)}
          />
        ))}
      </View>
      {creating ? (
        <NewPot
          onClose={() => setCreating(false)}
          onCreated={(pot) => {
            setCreating(false);
            open(pot);
          }}
        />
      ) : null}
    </Screen>
  );
}

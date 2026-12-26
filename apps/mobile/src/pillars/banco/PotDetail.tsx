import type { Pot } from '@lumen/contracts';
import { announce, Button, IconButton, Sheet, Text, space, StatusText } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { unlessGone } from '@/api/unlessGone';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { parseAmount } from './money';
import { usePotProgress } from './Pots';
import { ProgressBar } from './ProgressBar';
import { useBalance } from './useBalance';
import { useMoneyAction } from '@/purchases/useMoneyAction';

type Direction = 'deposits' | 'withdrawals';

/** Meter o sacar dinero de la hucha: importe y un botón que dice lo que va a pasar. */
function MoveSheet({
  pot,
  accountCents,
  direction,
  onMoved,
  onClose,
}: {
  pot: Pot;
  /** Lo que hay en la cuenta para meter en la hucha. */
  accountCents: number;
  direction: Direction;
  onMoved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const balance = useBalance();
  const [amount, setAmount] = useState('');
  const cents = parseAmount(amount);
  const adding = direction === 'deposits';
  const available = adding ? accountCents : pot.balanceCents;
  const short = cents !== null && cents > available;
  const move = useMoneyAction(
    `hucha:${pot.id}:${direction}`,
    async (amountCents: number, idempotencyKey) => {
      await bancoApi.movePot(pot.id, direction, { amountCents, idempotencyKey });
      announce(t(adding ? 'banco.said.added' : 'banco.said.taken', { amount: euros(amountCents) }));
      onMoved();
    },
  );
  const action = adding ? 'banco.add' : 'banco.take';
  return (
    <Sheet
      visible
      title={t(adding ? 'banco.addMoney' : 'banco.withdraw')}
      onClose={onClose}
      busy={move.busy}
    >
      <AmountField
        help={t(adding ? 'banco.available' : 'banco.inPot', {
          amount: balance.spoken(available),
        })}
        error={short ? t('banco.noFunds') : undefined}
        value={amount}
        onChangeText={setAmount}
        autoFocus
      />
      <StatusText message={move.error} />
      <Button
        label={cents ? t(action, { amount: euros(cents) }) : t('banco.continue')}
        block
        loading={move.busy}
        onPress={cents && !short ? () => void move.run(cents) : undefined}
      />
    </Sheet>
  );
}

/** Una hucha (m-ban-hucha, BAN-13): lo que lleva, su objetivo y meter, sacar o cerrarla. */
export default function PotDetail() {
  const { t } = useTranslation();
  const euros = useEuros();
  const balance = useBalance();
  const progress = usePotProgress();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [{ pots }, { account }] = await Promise.all([bancoApi.pots(), bancoApi.status()]);
    return {
      pot: pots.find((item) => item.id === id) ?? null,
      accountCents: account?.balanceCents ?? 0,
    };
  }, [id]);
  const { data, failed, missing, reload } = useResource(load);
  const [sheet, setSheet] = useState<Direction | 'close' | null>(null);
  const pot = data?.pot;
  const close = async () => {
    await unlessGone(bancoApi.closePot(id));
    announce(t('banco.said.potClosed'));
    router.back();
  };
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing || data?.pot === null}
      header={
        <ScreenHeader
          title={pot?.name ?? t('banco.pots')}
          leading={<BackButton />}
          actions={
            pot ? (
              <IconButton
                icon="papelera"
                label={t('banco.closePot')}
                onPress={() => setSheet('close')}
              />
            ) : undefined
          }
        />
      }
      footer={
        pot ? (
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <View style={{ flex: 1 }}>
              <Button
                label={t('banco.withdraw')}
                variant="secondary"
                block
                onPress={pot.balanceCents ? () => setSheet('withdrawals') : undefined}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t('banco.addMoney')} block onPress={() => setSheet('deposits')} />
            </View>
          </View>
        ) : undefined
      }
    >
      {pot ? (
        <>
          <View style={{ alignItems: 'center', gap: space[2] }}>
            <Text
              variant="amountXl"
              accessibilityRole="header"
              accessibilityLabel={balance.spoken(pot.balanceCents)}
            >
              {balance.shown(pot.balanceCents)}
            </Text>
            <Text tone="inkMuted">{progress(pot)}</Text>
          </View>
          {pot.goalCents && !balance.hidden ? (
            <View style={{ gap: space[2] }}>
              <ProgressBar value={pot.balanceCents / pot.goalCents} label={pot.name} />
              <Text variant="bodySm" tone="inkMuted" align="center">
                {pot.balanceCents >= pot.goalCents
                  ? t('banco.potReached')
                  : t('banco.potMissing', {
                      percent: Math.floor((pot.balanceCents * 100) / pot.goalCents),
                      amount: euros(pot.goalCents - pot.balanceCents),
                    })}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}
      {pot && (sheet === 'deposits' || sheet === 'withdrawals') ? (
        <MoveSheet
          pot={pot}
          accountCents={data.accountCents}
          direction={sheet}
          onClose={() => setSheet(null)}
          onMoved={() => {
            setSheet(null);
            void reload();
          }}
        />
      ) : null}
      {sheet === 'close' ? (
        <ConfirmSheet
          title={t('banco.closePot')}
          text={t('banco.closePotText')}
          onConfirm={close}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </Screen>
  );
}

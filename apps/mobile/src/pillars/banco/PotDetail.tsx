import type { Pot } from '@lumen/contracts';
import { Button, EmptyState, IconButton, Sheet, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { newOperationKey, parseAmount } from './money';
import { usePotProgress } from './Pots';
import { ProgressBar } from './ProgressBar';
import { useBalance } from './useBalance';

type Direction = 'deposits' | 'withdrawals';

/** Meter o sacar dinero de la hucha: importe y un botón que dice lo que va a pasar. */
function MoveSheet({
  pot,
  direction,
  onMoved,
  onClose,
}: {
  pot: Pot;
  direction: Direction;
  onMoved: (pot: Pot) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const balance = useBalance();
  const [amount, setAmount] = useState('');
  // Una clave por operación: si la red falla y se reintenta, el dinero no se mueve dos veces.
  const key = useRef(newOperationKey());
  const cents = parseAmount(amount);
  const adding = direction === 'deposits';
  const short = !adding && cents !== null && cents > pot.balanceCents;
  const move = useAction(async () => {
    if (!cents) return;
    onMoved(
      await bancoApi.movePot(pot.id, direction, {
        amountCents: cents,
        idempotencyKey: key.current,
      }),
    );
  });
  const action = adding ? 'banco.add' : 'banco.take';
  return (
    <Sheet visible title={t(adding ? 'banco.addMoney' : 'banco.withdraw')} onClose={onClose}>
      <AmountField
        help={
          adding
            ? t('banco.amountHelp')
            : t('banco.inPot', { amount: balance.spoken(pot.balanceCents) })
        }
        error={short ? t('banco.noFunds') : undefined}
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          key.current = newOperationKey();
        }}
        autoFocus
      />
      {move.error ? <Text tone="danger">{move.error}</Text> : null}
      <Button
        label={cents ? t(action, { amount: euros(cents) }) : t('banco.continue')}
        block
        loading={move.busy}
        onPress={cents && !short ? () => void move.run() : undefined}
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
  const load = useCallback(
    async () => (await bancoApi.pots()).pots.find((pot) => pot.id === id) ?? null,
    [id],
  );
  const { data, failed } = useResource(load);
  const [moved, setMoved] = useState<Pot | null>(null);
  const [sheet, setSheet] = useState<Direction | 'close' | null>(null);
  const pot = moved ?? data;
  const close = useAction(async () => {
    await bancoApi.closePot(id);
    router.back();
  });
  return (
    <Screen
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
      {failed ? <EmptyState icon="sin-conexion" title={t('banco.loadFailed')} /> : null}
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
          direction={sheet}
          onClose={() => setSheet(null)}
          onMoved={(next) => {
            setMoved(next);
            setSheet(null);
          }}
        />
      ) : null}
      <Sheet visible={sheet === 'close'} title={t('banco.closePot')} onClose={() => setSheet(null)}>
        <Text tone="inkMuted">{t('banco.closePotText')}</Text>
        {close.error ? <Text tone="danger">{close.error}</Text> : null}
        <Button
          label={t('banco.closePot')}
          variant="danger"
          block
          loading={close.busy}
          onPress={() => void close.run()}
        />
      </Sheet>
    </Screen>
  );
}

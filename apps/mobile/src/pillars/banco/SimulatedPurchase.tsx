import {
  CARD_CHANNELS,
  type CardChannel,
  type CardPurchase,
  type Movement,
} from '@lumen/contracts';
import { Button, Chip, Sheet, Switch, Text, space, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useEuros } from '@/purchases/useEuros';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { parseAmount } from './money';
import { useMoneyAction } from '@/purchases/useMoneyAction';

/** Por qué la ha rechazado la tarjeta, si se puede saber: así se ve qué control tocar. */
async function withReason(cardId: string, error: unknown): Promise<unknown> {
  if (!(error instanceof ApiError) || error.code !== 'CARD_DECLINED') return error;
  const last = await bancoApi.cardDeclines(cardId).then(
    ({ declines }) => declines[0],
    () => undefined,
  );
  return last ? new ActionError(`banco.declineReason.${last.reason}`) : error;
}

/**
 * Compra simulada con una tarjeta. Solo existe en el banco de pruebas: sirve para ver cómo actúan
 * los controles, porque aún no hay comercios de verdad.
 */
export function SimulatedPurchase({
  cardId,
  onDone,
  onClose,
}: {
  cardId: string;
  onDone: (movement: Movement) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [amount, setAmount] = useState('12');
  const [channel, setChannel] = useState<CardChannel>('online');
  const [abroad, setAbroad] = useState(false);
  const [gambling, setGambling] = useState(false);
  const cents = parseAmount(amount);
  const buy = useMoneyAction(
    `compra:${cardId}`,
    async (purchase: Omit<CardPurchase, 'idempotencyKey'>, idempotencyKey) => {
      const bought = await bancoApi
        .purchase(cardId, { ...purchase, idempotencyKey })
        .catch(async (error: unknown) => {
          throw await withReason(cardId, error);
        });
      onDone(bought);
    },
  );
  const send = (amountCents: number) =>
    void buy.run({
      amountCents,
      merchant: t(channel === 'cajero' ? 'banco.channels.cajero' : 'banco.testMerchant'),
      channel,
      abroad,
      category: gambling ? 'juego' : null,
    });
  return (
    <Sheet visible title={t('banco.simulatePurchase')} onClose={onClose} busy={buy.busy}>
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.simulateText')}
      </Text>
      <AmountField value={amount} onChangeText={setAmount} />
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('banco.channel')}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}
      >
        {CARD_CHANNELS.map((option) => (
          <Chip
            key={option}
            label={t(`banco.channels.${option}`)}
            selected={channel === option}
            onPress={() => setChannel(option)}
          />
        ))}
      </View>
      <View>
        <Switch label={t('banco.abroadPurchase')} value={abroad} onChange={setAbroad} />
        <Switch label={t('banco.categories.juego')} value={gambling} onChange={setGambling} last />
      </View>
      <StatusText message={buy.error} />
      <Button
        label={cents ? t('banco.buy', { amount: euros(cents) }) : t('banco.pay')}
        block
        loading={buy.busy}
        onPress={cents ? () => send(cents) : undefined}
      />
    </Sheet>
  );
}

import { CARD_CHANNELS, type CardChannel, type Movement } from '@lumen/contracts';
import { Button, Chip, Sheet, Switch, Text, space } from '@lumen/ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { newOperationKey, parseAmount } from './money';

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
  const key = useRef(newOperationKey());
  const cents = parseAmount(amount);
  const buy = useAction(async () => {
    if (!cents) return;
    const movement = await bancoApi.purchase(cardId, {
      amountCents: cents,
      merchant: t(channel === 'cajero' ? 'banco.channels.cajero' : 'banco.testMerchant'),
      channel,
      abroad,
      category: gambling ? 'juego' : null,
      idempotencyKey: key.current,
    });
    onDone(movement);
  });
  /** Cada cambio es otra compra: clave nueva. */
  const change = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      key.current = newOperationKey();
    };
  };
  return (
    <Sheet visible title={t('banco.simulatePurchase')} onClose={onClose}>
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.simulateText')}
      </Text>
      <AmountField value={amount} onChangeText={change(setAmount)} />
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
            onPress={() => change(setChannel)(option)}
          />
        ))}
      </View>
      <View>
        <Switch label={t('banco.abroadPurchase')} value={abroad} onChange={change(setAbroad)} />
        <Switch
          label={t('banco.categories.juego')}
          value={gambling}
          onChange={change(setGambling)}
          last
        />
      </View>
      {buy.error ? <Text tone="danger">{buy.error}</Text> : null}
      <Button
        label={cents ? t('banco.buy', { amount: euros(cents) }) : t('banco.pay')}
        block
        loading={buy.busy}
        onPress={cents ? () => void buy.run() : undefined}
      />
    </Sheet>
  );
}

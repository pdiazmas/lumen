import { TOPUP_SOURCES, type Movement, type TopupSource } from '@lumen/contracts';
import { Button, Chip, ListItem, PaymentSheet, Text, type IconName } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AmountField } from './AmountField';
import { bancoApi } from './api';
import { Done } from './Done';
import { parseAmount } from './money';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { HorizontalRow } from '@/shell/HorizontalRow';

const QUICK_EUROS = [20, 50, 100, 200];
const SOURCE_ICONS: Record<TopupSource, IconName> = { tarjeta: 'tarjeta', monedero: 'movil' };

/**
 * Recargar la cuenta (m-ban-recargar, BAN-11). En el banco de pruebas la recarga es simulada: no se
 * cobra a ninguna tarjeta. La hoja de pago pide confirmar antes de mover nada. Con `volver` se abrió
 * a mitad de una compra, y al acabar se regresa a ella (R7B-01); `importe` es lo que le falta.
 */
export default function Topup() {
  const { t } = useTranslation();
  const { volver, importe = '50' } = useLocalSearchParams<{ volver?: string; importe?: string }>();
  const euros = useEuros();
  const [amount, setAmount] = useState(importe);
  const [source, setSource] = useState<TopupSource>('tarjeta');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<Movement | null>(null);
  const cents = parseAmount(amount);
  const topup = useMoneyAction(
    'recarga',
    async (body: { amountCents: number; source: TopupSource }, idempotencyKey) => {
      const movement = await bancoApi.topup({ ...body, idempotencyKey });
      setDone(movement);
      setConfirming(false);
      return movement;
    },
  );
  const confirm = () => {
    topup.reset();
    setConfirming(true);
  };
  if (done) {
    return (
      <Done
        title={t('banco.topupDone')}
        headline={t('banco.topupDone')}
        text={t('banco.topupDoneText', { amount: euros(done.amountCents) })}
        back={
          volver
            ? {
                label: volver === 'compra' ? 'purchase.backToPayment' : 'banco.done',
                go: () => router.back(),
              }
            : undefined
        }
        repeated={topup.repeated && { at: done.at, onAgain: () => setDone(null) }}
      />
    );
  }
  return (
    <Screen
      header={<ScreenHeader title={t('banco.topup')} leading={<BackButton />} />}
      footer={
        <Button
          label={cents ? t('banco.topupAmount', { amount: euros(cents) }) : t('banco.topup')}
          block
          onPress={cents ? confirm : undefined}
        />
      }
    >
      <AmountField help={t('banco.amountHelp')} value={amount} onChangeText={setAmount} />
      {/* Los importes rápidos en una sola fila, sin partirse en dos líneas. */}
      <HorizontalRow>
        {QUICK_EUROS.map((value) => (
          <Chip
            key={value}
            label={euros(value * 100)}
            selected={cents === value * 100}
            onPress={() => setAmount(String(value))}
          />
        ))}
      </HorizontalRow>
      <ListSection title={t('banco.topupSource')} radiogroup>
        <View>
          {TOPUP_SOURCES.map((option, i) => (
            <ListItem
              key={option}
              icon={SOURCE_ICONS[option]}
              title={t(`banco.sources.${option}`)}
              selected={source === option}
              last={i === TOPUP_SOURCES.length - 1}
              onPress={() => setSource(option)}
            />
          ))}
        </View>
      </ListSection>
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.sandboxText')}
      </Text>
      <PaymentSheet
        visible={confirming}
        title={t('banco.confirmTopup')}
        amount={cents ? euros(cents) : ''}
        details={[
          { label: t('banco.from'), value: t(`banco.sources.${source}`) },
          { label: t('banco.to'), value: t('banco.account') },
          { label: t('banco.fee'), value: euros(0) },
        ]}
        confirmLabel={t('banco.confirm')}
        cancelLabel={t('banco.cancel')}
        onConfirm={() => (cents ? void topup.run({ amountCents: cents, source }) : undefined)}
        onClose={() => setConfirming(false)}
        loading={topup.busy}
        error={topup.error}
        note={t('banco.sandboxText')}
      />
    </Screen>
  );
}

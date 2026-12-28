import { CARD_NAME_MAX, type Card } from '@lumen/contracts';
import { Button, EmptyState, Text, TextField, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { bancoApi } from './api';
import { Details } from './Details';
import { Done } from './Done';

const NAME_MIN = 2;
const ADDRESS_MIN = 5;

/** Pedir la tarjeta física (m-ban-tarjeta-fisica, BAN-04). */
export default function OrderCard() {
  const { t } = useTranslation();
  const euros = useEuros();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [ordered, setOrdered] = useState<Card | null>(null);
  const [existing, setExisting] = useState<Card | null>(null);
  const order = useConfirmedAction(
    async () => {
      try {
        setOrdered(await bancoApi.orderCard({ nameOnCard: name, address }));
      } catch (error) {
        // Solo hay una por persona: si ya está pedida, quizá tras un corte, se enseña (R9B-05).
        if (!(error instanceof ApiError) || error.code !== 'CONFLICT') throw error;
        const { cards } = await bancoApi.cards();
        const physical = cards.find((card) => card.kind === 'fisica');
        if (!physical) throw error;
        setExisting(physical);
      }
    },
    { NETWORK: 'banco.orderUncertain', INTERNAL: 'banco.orderUncertain' },
    { reason: 'banco.confirmFor.order' },
  );
  const ready = name.trim().length >= NAME_MIN && address.trim().length >= ADDRESS_MIN;
  if (ordered) {
    return (
      <Done
        title={t('banco.orderedTitle')}
        headline={t('banco.orderedTitle')}
        text={t('banco.orderedText')}
      />
    );
  }
  const header = <ScreenHeader title={t('banco.orderPhysical')} leading={<BackButton />} />;
  if (existing) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="tarjeta"
          title={t('banco.orderExists')}
          text={t('banco.orderExistsText')}
          action={
            <Button
              label={t('banco.orderSee')}
              onPress={() =>
                router.replace({ pathname: '/banco/tarjeta/[id]', params: { id: existing.id } })
              }
            />
          }
        />
      </Screen>
    );
  }
  return (
    <Screen
      header={header}
      footer={
        <Button
          label={t('banco.orderCard')}
          block
          loading={order.busy}
          onPress={ready ? () => void order.run() : undefined}
        />
      }
    >
      <TextField
        label={t('banco.physicalName')}
        value={name}
        onChangeText={setName}
        autoCapitalize="characters"
        maxLength={CARD_NAME_MAX}
      />
      <TextField
        label={t('banco.shippingAddress')}
        value={address}
        onChangeText={setAddress}
        maxLength={200}
      />
      <Details
        rows={[
          { label: t('banco.shipping'), value: t('banco.shippingTime') },
          { label: t('banco.cost'), value: euros(0) },
        ]}
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.orderNote')}
      </Text>
      {ready ? null : <StatusText message={t('banco.orderNeeds')} tone="inkMuted" />}
      <StatusText message={order.error} />
      {order.sheet}
    </Screen>
  );
}

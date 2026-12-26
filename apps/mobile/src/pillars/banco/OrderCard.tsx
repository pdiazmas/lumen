import { CARD_NAME_MAX, type Card } from '@lumen/contracts';
import { Button, Text, TextField, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const order = useConfirmedAction(
    async () => setOrdered(await bancoApi.orderCard({ nameOnCard: name, address })),
    undefined,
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
  return (
    <Screen
      header={<ScreenHeader title={t('banco.orderPhysical')} leading={<BackButton />} />}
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

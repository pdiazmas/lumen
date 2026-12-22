import { Button, EmptyState, Text } from '@lumen/ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
import { bancoApi } from './api';
import { newOperationKey } from './money';

/**
 * Cashback (BAN-21): el 1 % de lo pagado en LUMEN (pedidos de Comida), cuando el pago ya no admite
 * devolución. Se pasa a la cuenta al tocar el botón; es un ingreso, no un pago.
 */
export default function Cashback() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data, failed, reload } = useFocusedResource(bancoApi.cashback);
  // Una clave por abono: si la red falla y se reintenta, no se abona dos veces.
  const key = useRef(newOperationKey());
  const claim = useAction(async () => {
    await bancoApi.claimCashback(key.current);
    key.current = newOperationKey();
    await reload();
  });
  const pending = data?.pendingCents ?? 0;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('banco.cashback.title')} leading={<BackButton />} />}
      footer={
        pending > 0 ? (
          <Button
            label={t('banco.cashback.claim', { amount: euros(pending) })}
            variant="primary"
            block
            loading={claim.busy}
            onPress={() => void claim.run()}
          />
        ) : undefined
      }
    >
      {data ? (
        <StatGrid
          stats={[
            { label: t('banco.cashback.pending'), value: euros(pending) },
            { label: t('banco.cashback.earned'), value: euros(data.earnedCents) },
          ]}
        />
      ) : null}
      {data && !pending && !data.earnedCents ? (
        <EmptyState
          icon="estrella"
          title={t('banco.cashback.none')}
          text={t('banco.cashback.noneText')}
        />
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('banco.cashback.help')}
      </Text>
      {claim.error ? <Text tone="danger">{claim.error}</Text> : null}
    </Screen>
  );
}

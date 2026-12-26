import { announce, Button, EmptyState, Text, StatusText } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { StatGrid } from '@/shell/StatGrid';
import { bancoApi } from './api';
import { useMoneyAction } from '@/purchases/useMoneyAction';

/**
 * Cashback (BAN-21): el 1 % de lo pagado en LUMEN (pedidos de Comida), cuando el pago ya no admite
 * devolución. Se pasa a la cuenta al tocar el botón; es un ingreso, no un pago.
 */
export default function Cashback() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data, failed, reload } = useFocusedResource(bancoApi.cashback);
  const claim = useMoneyAction('cashback', async (cents: number, idempotencyKey) => {
    await bancoApi.claimCashback(idempotencyKey);
    announce(t('banco.said.cashback', { amount: euros(cents) }));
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
            onPress={() => void claim.run(pending)}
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
      <StatusText message={claim.error} />
    </Screen>
  );
}

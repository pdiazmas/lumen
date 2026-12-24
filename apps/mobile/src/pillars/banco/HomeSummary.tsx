import { Button, IconButton, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { SummaryCard } from '@/center/SummaryCard';
import { useEuros } from '@/purchases/useEuros';
import { usePreferences } from '@/state/preferences';
import { bancoApi } from './api';
import { pillarPhotos } from '@/shell/photos';

/**
 * Banco en Inicio (TRV-02): el saldo y las dos cosas que más se hacen con él. Sin cuenta, invita a
 * abrirla; si Banco no responde, Inicio sigue sin esta tarjeta. El saldo se puede tapar: Inicio es
 * lo primero que ve quien mire el móvil de otra persona.
 */
export default function BancoHomeSummary() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { data: status } = useFocusedResource(bancoApi.status);
  const hidden = usePreferences((s) => s.hideBalance);
  const setHidden = usePreferences((s) => s.setHideBalance);
  if (!status) return null;
  const { account } = status;
  const balance = account ? euros(account.balanceCents) : '';
  return (
    <SummaryCard
      icon="banco"
      photo={pillarPhotos.banco}
      label={t('nav.banco')}
      href="/banco"
      accessibilityLabel={
        account
          ? hidden
            ? t('banco.balanceHidden')
            : `${t('banco.balance')}: ${balance}`
          : t('banco.homeOpenTitle')
      }
      action={
        account ? (
          <IconButton
            icon={hidden ? 'ver' : 'ocultar'}
            label={t(hidden ? 'banco.showBalance' : 'banco.hideBalance')}
            onPress={() => setHidden(!hidden)}
          />
        ) : undefined
      }
    >
      {account ? (
        <>
          <View style={{ gap: space[1] }}>
            <Text variant="bodySm" tone="inkMuted">
              {t('banco.balance')}
            </Text>
            <Text
              variant="amountXl"
              accessibilityLabel={hidden ? t('banco.balanceHidden') : balance}
            >
              {hidden ? '•••••' : balance}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <Button
              label={t('banco.send')}
              icon="enviar"
              variant="solid"
              small
              onPress={() => router.push('/banco/enviar')}
            />
            <Button
              label={t('banco.topup')}
              icon="anadir"
              variant="secondary"
              small
              onPress={() => router.push('/banco/recargar')}
            />
          </View>
        </>
      ) : (
        <View style={{ gap: space[1] }}>
          <Text variant="titleMd">{t('banco.homeOpenTitle')}</Text>
          <Text tone="inkMuted">{t('banco.homeOpenText')}</Text>
        </View>
      )}
    </SummaryCard>
  );
}

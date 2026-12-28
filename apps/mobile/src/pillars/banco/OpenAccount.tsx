import { EMPLOYMENT_STATUSES, type BankStatus, type EmploymentStatus } from '@lumen/contracts';
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  SecurityAlert,
  Text,
  TextField,
  space,
  StatusText,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useOpenedFromElsewhere } from '@/shell/useIsSectionRoot';
import { bancoApi } from './api';

const ADDRESS_MIN = 5;

/**
 * Abrir la cuenta (m-ban-abrir, BAN-01, BAN-45): con la identidad ya verificada solo faltan la
 * dirección fiscal y la situación laboral. Sin verificar, se pide verificarla primero (NUC-06).
 */
export function OpenAccount({
  status: { verified, restricted },
  onOpened,
}: {
  status: BankStatus;
  onOpened: () => void;
}) {
  const { t } = useTranslation();
  const fromPurchase = useOpenedFromElsewhere();
  const [address, setAddress] = useState('');
  const [employment, setEmployment] = useState<EmploymentStatus | null>(null);
  const [accepted, setAccepted] = useState(false);
  const open = useAction(async () => {
    if (!employment) return;
    await bancoApi.open({ address: address.trim(), employment, acceptTerms: true });
    onOpened();
  });
  if (restricted) {
    return (
      <Screen header={<ScreenHeader title={t('banco.openTitle')} />}>
        <EmptyState
          icon="banco"
          title={t('banco.cashOut.restricted')}
          text={t('banco.cashOut.noOpening')}
        />
      </Screen>
    );
  }
  const ready = address.trim().length >= ADDRESS_MIN && employment !== null && accepted;
  return (
    <Screen
      header={<ScreenHeader title={t('banco.openTitle')} />}
      footer={
        verified ? (
          <Button
            label={t('banco.openAccount')}
            block
            loading={open.busy}
            onPress={ready ? () => void open.run() : undefined}
          />
        ) : (
          <Button
            label={t('banco.verifyFirst')}
            block
            onPress={() =>
              router.push({
                pathname: '/verificacion',
                params: { volver: fromPurchase ? '/banco?volver=1' : '/banco' },
              })
            }
          />
        )
      }
    >
      <EmptyState
        icon="banco"
        title={t('banco.openHeadline')}
        text={t(verified ? 'banco.openVerified' : 'banco.openUnverified')}
      />
      {verified ? (
        <>
          <TextField
            label={t('banco.address')}
            help={t('banco.addressHelp')}
            value={address}
            onChangeText={setAddress}
            autoComplete="street-address"
            maxLength={200}
          />
          <View accessibilityRole="radiogroup" accessibilityLabel={t('banco.employment')}>
            <Text variant="label" tone="inkMuted" style={{ marginBottom: space[2] }}>
              {t('banco.employment')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {EMPLOYMENT_STATUSES.map((status) => (
                <Chip
                  key={status}
                  label={t(`banco.employmentOptions.${status}`)}
                  selected={employment === status}
                  onPress={() => setEmployment(status)}
                />
              ))}
            </View>
          </View>
          <SecurityAlert
            tone="info"
            icon="candado"
            title={t('banco.custodyTitle')}
            text={t('banco.fees.custodyText')}
          />
          <Button
            label={t('banco.seeFees')}
            variant="ghost"
            onPress={() => router.push('/banco/comisiones')}
          />
          <Checkbox label={t('banco.acceptTerms')} value={accepted} onChange={setAccepted} />
          <StatusText message={open.error} />
        </>
      ) : null}
    </Screen>
  );
}

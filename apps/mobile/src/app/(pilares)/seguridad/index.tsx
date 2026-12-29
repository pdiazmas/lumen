import type { Account } from '@lumen/contracts';
import { ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { accountApi } from '@/api/identity';
import { safetyApi } from '@/api/safety';
import { useFocusedResource } from '@/api/useFocusedResource';
import { passkeysSupported } from '@/api/passkeys';
import { RecoveryAlert } from '@/features/access/RecoveryAlert';
import { compiledPillars } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

const loadSecurity = async () => {
  const [account, sessions, recovery] = await Promise.all([
    accountApi.me(),
    accountApi.sessions(),
    safetyApi.pendingRecovery(),
  ]);
  return { account, sessions: sessions.length, recovery };
};

/** Lo que le falta a la cuenta para estar protegida, sin pedir lo que ya tiene. */
const missingText = (account: Account, passkeys: boolean) => {
  if (account.secondFactor) return 'security.improvePasskey';
  return passkeys && account.passkeys === 0
    ? 'security.improveText'
    : 'security.improveTextNoPasskey';
};

const identityStatus = (account: Account, t: TFunction) => {
  if (account.verified) return t('kyc.verified');
  return account.verification === 'pending' ? t('kyc.pending') : '';
};

/** Seguridad (m-nuc-seguridad): acceso, dispositivos y emergencia. */
export default function Seguridad() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(loadSecurity);
  // Donde no se pueden crear passkeys (iOS y Android, D-21), basta con los dos pasos.
  const passkeys = passkeysSupported();
  const strong = !!data && data.account.secondFactor && (!passkeys || data.account.passkeys > 0);
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('security.title')} leading={<BackButton />} />}
    >
      <RecoveryAlert recovery={data?.recovery} onChange={reload} />
      {data ? (
        <SecurityAlert
          tone={strong ? 'success' : 'warning'}
          icon={strong ? 'verificado' : 'escudo-alerta'}
          title={t(strong ? 'security.protected' : 'security.improve')}
          text={
            strong
              ? t(
                  data.account.passkeys > 0
                    ? 'security.protectedText'
                    : 'security.protectedTextNoPasskey',
                  { count: data.sessions },
                )
              : t(missingText(data.account, passkeys))
          }
        />
      ) : null}
      <ListSection title={t('security.access')}>
        <ListItem
          icon="huella"
          title={t('security.passkeys')}
          trailing={<Text tone="inkMuted">{String(data?.account.passkeys ?? '')}</Text>}
          chevron
          onPress={() => router.push('/seguridad/passkeys')}
        />
        <ListItem
          icon="llave"
          title={t('security.secondFactor')}
          trailing={
            <Text tone="inkMuted">
              {data ? t(data.account.secondFactor ? 'security.active' : 'security.inactive') : ''}
            </Text>
          }
          chevron
          last
          onPress={() => router.push('/seguridad/dos-pasos')}
        />
      </ListSection>
      <ListSection title={t('security.identity')}>
        <ListItem
          icon="verificado"
          title={t('kyc.title')}
          trailing={<Text tone="inkMuted">{data ? identityStatus(data.account, t) : ''}</Text>}
          chevron={!data?.account.verified}
          last
          onPress={data?.account.verified ? undefined : () => router.push('/verificacion')}
        />
      </ListSection>
      <ListSection title={t('security.devices')}>
        {Platform.OS === 'web' ? null : (
          <ListItem
            icon="qr"
            title={t('approve.title')}
            subtitle={t('approve.sub')}
            chevron
            onPress={() => router.push('/seguridad/aprobar')}
          />
        )}
        <ListItem
          icon="movil"
          title={t('security.sessions')}
          trailing={<Text tone="inkMuted">{String(data?.sessions ?? '')}</Text>}
          chevron
          last
          onPress={() => router.push('/seguridad/sesiones')}
        />
      </ListSection>
      <ListSection title={t('safety.emergency')}>
        <ListItem
          icon="escudo-alerta"
          title={t('safety.emergencyTitle')}
          subtitle={t(
            compiledPillars().includes('banco') ? 'safety.emergencySub' : 'safety.emergencySubCore',
          )}
          chevron
          onPress={() => router.push('/seguridad/emergencia')}
        />
        <ListItem
          icon="alerta"
          title={t('moderation.mine')}
          chevron
          last
          onPress={() => router.push('/seguridad/denuncias')}
        />
      </ListSection>
    </Screen>
  );
}

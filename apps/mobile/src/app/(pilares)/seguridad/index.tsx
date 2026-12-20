import type { Account } from '@lumen/contracts';
import { ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

const loadSecurity = async () => {
  const [account, sessions] = await Promise.all([accountApi.me(), accountApi.sessions()]);
  return { account, sessions: sessions.length };
};

const identityStatus = (account: Account, t: TFunction) => {
  if (account.verified) return t('kyc.verified');
  return account.verification === 'pending' ? t('kyc.pending') : '';
};

/** Seguridad (m-nuc-seguridad): acceso, dispositivos y emergencia. */
export default function Seguridad() {
  const { t } = useTranslation();
  const { data } = useResource(loadSecurity);
  const strong = !!data && data.account.passkeys > 0 && data.account.secondFactor;
  return (
    <Screen header={<ScreenHeader title={t('security.title')} leading={<BackButton />} />}>
      {data ? (
        <SecurityAlert
          tone={strong ? 'success' : 'warning'}
          icon={strong ? 'verificado' : 'escudo-alerta'}
          title={t(strong ? 'security.protected' : 'security.improve')}
          text={
            strong
              ? t('security.protectedText', { count: data.sessions })
              : t('security.improveText')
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
        <ListItem
          icon="perfil"
          title={t('security.sessions')}
          trailing={<Text tone="inkMuted">{String(data?.sessions ?? '')}</Text>}
          chevron
          last
          onPress={() => router.push('/seguridad/sesiones')}
        />
      </ListSection>
    </Screen>
  );
}

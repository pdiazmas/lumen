import { ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { passkeysSupported } from '@/api/passkeys';
import { useFocusedResource } from '@/api/useFocusedResource';
import { AuthScreen } from '@/shell/AuthScreen';

import { recoveryStorage } from '@/state/tokenStorage';

/** Recuperar la cuenta (m-nuc-recuperar, NUC-14). */
export default function Recuperar() {
  const { t } = useTranslation();
  const load = useCallback(() => recoveryStorage.load(), []);
  const { data: ongoing } = useFocusedResource(load);
  return (
    <AuthScreen title={t('safety.recoverTitle')}>
      <Text tone="inkMuted">{t('safety.recoverIntro')}</Text>
      <View>
        {ongoing ? (
          <ListItem
            icon="calendario"
            title={t('safety.recoverOngoing')}
            subtitle={t('safety.recoverOngoingSub')}
            chevron
            onPress={() => router.push('/recuperar/espera')}
          />
        ) : null}
        <ListItem
          icon="verificado"
          title={t('safety.recoverIdentity')}
          subtitle={t('safety.recoverIdentitySub')}
          chevron
          onPress={() => router.push('/recuperar/identidad')}
        />
        {passkeysSupported() ? (
          <ListItem
            icon="huella"
            title={t('safety.recoverPasskey')}
            subtitle={t('safety.recoverPasskeySub')}
            chevron
            onPress={() => router.push('/entrar')}
          />
        ) : null}
        <ListItem
          icon="chat"
          title={t('support.contact')}
          subtitle={t('support.contactSub')}
          chevron
          last
          onPress={() => router.push('/recuperar/soporte')}
        />
      </View>
      <SecurityAlert
        icon="alerta"
        title={t('safety.recoverWaitTitle')}
        text={t('safety.recoverWaitText')}
      />
    </AuthScreen>
  );
}

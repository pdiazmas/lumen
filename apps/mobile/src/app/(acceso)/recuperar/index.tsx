import { ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { passkeysSupported } from '@/api/passkeys';
import { AuthScreen } from '@/shell/AuthScreen';

/** Recuperar la cuenta (m-nuc-recuperar, NUC-14). */
export default function Recuperar() {
  const { t } = useTranslation();
  return (
    <AuthScreen title={t('safety.recoverTitle')}>
      <Text tone="inkMuted">{t('safety.recoverIntro')}</Text>
      <View>
        <ListItem
          icon="verificado"
          title={t('safety.recoverIdentity')}
          subtitle={t('safety.recoverIdentitySub')}
          chevron
          last={!passkeysSupported()}
          onPress={() => router.push('/recuperar/identidad')}
        />
        {passkeysSupported() ? (
          <ListItem
            icon="huella"
            title={t('safety.recoverPasskey')}
            subtitle={t('safety.recoverPasskeySub')}
            chevron
            last
            onPress={() => router.push('/entrar')}
          />
        ) : null}
      </View>
      <SecurityAlert
        icon="alerta"
        title={t('safety.recoverWaitTitle')}
        text={t('safety.recoverWaitText')}
      />
    </AuthScreen>
  );
}

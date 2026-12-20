import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { passkeysSupported } from '@/api/passkeys';
import { useAction } from '@/api/useAction';
import { addPasskeyHere } from '@/features/access/addPasskey';
import { AuthScreen } from '@/shell/AuthScreen';

/** Entra sin contraseña (m-nuc-passkey): ofrece crear la passkey tras el alta. */
export default function PasskeyOffer() {
  const { t } = useTranslation();
  const supported = passkeysSupported();
  const goHome = () => router.replace('/inicio');
  const { run, busy, error } = useAction(async () => {
    await addPasskeyHere();
    goHome();
  });

  return (
    <AuthScreen
      root
      title={t('auth.passkeyTitle')}
      footer={
        <>
          {supported ? (
            <Button
              label={t('auth.passkeyButton')}
              icon="huella"
              block
              loading={busy}
              onPress={() => void run()}
            />
          ) : null}
          <Button label={t('auth.notNow')} variant="ghost" block onPress={goHome} />
        </>
      }
    >
      <EmptyState icon="huella" title={t('auth.passkeyCreate')} text={t('auth.passkeyIntro')} />
      <View>
        <ListItem
          icon="candado"
          title={t('auth.passkeyLocal')}
          subtitle={t('auth.passkeyLocalSub')}
        />
        <ListItem
          icon="anadir"
          title={t('auth.passkeyMany')}
          subtitle={t('auth.passkeyManySub')}
          last
        />
      </View>
      {!supported ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('auth.passkeyUnavailable')}
        </Text>
      ) : null}
      {error ? (
        <Text variant="bodySm" tone="danger">
          {error}
        </Text>
      ) : null}
    </AuthScreen>
  );
}

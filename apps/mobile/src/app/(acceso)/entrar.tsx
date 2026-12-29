import { Button, Logo, StatusText, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { completeSignIn } from '@/api/completeSignIn';
import { authApi } from '@/api/identity';
import { passkeysSupported, signWithPasskey } from '@/api/passkeys';
import { useAction } from '@/api/useAction';
import { RememberBrowser } from '@/features/access/RememberBrowser';
import { BackButton } from '@/shell/BackButton';
import { HeroScreen } from '@/shell/HeroScreen';

/** Entrar (m-nuc-entrar): passkey primero; código como alternativa. */
export default function Entrar() {
  const { t } = useTranslation();
  const supported = passkeysSupported();
  const { run, busy, error } = useAction(async () => {
    const { challengeId, options } = await authApi.passkeyOptions();
    await completeSignIn(await authApi.passkeyVerify(challengeId, await signWithPasskey(options)));
  });

  return (
    <HeroScreen
      leading={<BackButton />}
      actions={
        <>
          {supported ? (
            <Button
              label={t('auth.enterPasskey')}
              icon="huella"
              block
              loading={busy}
              onPress={() => void run()}
            />
          ) : null}
          <Button
            label={t('auth.useCode')}
            variant={supported ? 'secondary' : 'primary'}
            block
            onPress={() => router.push('/entrar-con-codigo')}
          />
          {Platform.OS === 'web' ? (
            <Button
              label={t('approve.enterTitle')}
              icon="movil"
              variant="secondary"
              block
              onPress={() => router.push('/entrar-con-movil')}
            />
          ) : null}
          <Button
            label={t('auth.cantSignIn')}
            variant="ghost"
            block
            onPress={() => router.push('/recuperar')}
          />
        </>
      }
    >
      <Logo height={44} />
      <Text variant="titleLg" accessibilityRole="header">
        {t('auth.welcomeBack')}
      </Text>
      <Text tone="inkMuted">{t(supported ? 'auth.signInPasskey' : 'auth.codeHelp')}</Text>
      <RememberBrowser />
      <StatusText variant="bodySm" message={error} />
    </HeroScreen>
  );
}

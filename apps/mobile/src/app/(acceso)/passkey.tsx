import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { passkeysSupported } from '@/api/passkeys';
import { useAction } from '@/api/useAction';
import { addPasskeyHere } from '@/features/access/addPasskey';
import { ONBOARDING_STEPS } from '@/features/access/onboarding';
import { AuthScreen } from '@/shell/AuthScreen';

const NEXT = '/pilares';

/** Entra sin contraseña (m-nuc-passkey): ofrece crear la passkey tras el alta, solo si se puede. */
export default function PasskeyOffer() {
  const { t } = useTranslation();
  const { run, busy, error } = useAction(async () => {
    await addPasskeyHere();
    router.replace(NEXT);
  });
  if (!passkeysSupported()) return <Redirect href={NEXT} />;

  return (
    <AuthScreen
      root
      title={t('auth.passkeyTitle')}
      step={{ current: 1, total: ONBOARDING_STEPS }}
      footer={
        <>
          <Button
            label={t('auth.passkeyButton')}
            icon="huella"
            block
            loading={busy}
            onPress={() => void run()}
          />
          <Button
            label={t('auth.notNow')}
            variant="ghost"
            block
            onPress={() => router.replace(NEXT)}
          />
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
      {error ? (
        <Text variant="bodySm" tone="danger">
          {error}
        </Text>
      ) : null}
    </AuthScreen>
  );
}

import { Button, EmptyState, ListItem, StatusText } from '@lumen/ui';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { passkeysSupported } from '@/api/passkeys';
import { refreshAccount } from '@/api/refreshAccount';
import { addPasskeyHere } from '@/features/access/addPasskey';
import { goToStep, ONBOARDING_STEPS } from '@/features/access/onboarding';
import { AuthScreen } from '@/shell/AuthScreen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';

const NEXT = '/pilares';

/** Entra sin contraseña (m-nuc-passkey): ofrece crear la passkey tras el alta, solo si se puede. */
export default function PasskeyOffer() {
  const { t } = useTranslation();
  const { run, busy, error, sheet } = useConfirmedAction(async () => {
    await addPasskeyHere();
    // Sin red después de crearla, se sigue igual: la cuenta se vuelve a pedir al abrir la app.
    await refreshAccount().catch(() => undefined);
    await goToStep(NEXT);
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
            onPress={() => void goToStep(NEXT)}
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
      <StatusText variant="bodySm" message={error} />
      {sheet}
    </AuthScreen>
  );
}

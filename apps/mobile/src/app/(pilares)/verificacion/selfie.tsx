import { Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { CaptureScreen } from '@/features/kyc/CaptureScreen';
import { useSession } from '@/state/session';

/** Prueba de vida (m-nuc-kyc-selfie): cierra la verificación y muestra el resultado. */
export default function VerificacionSelfie() {
  const { t } = useTranslation();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { run, busy, error } = useAction(async () => {
    const { verification } = await accountApi.completeVerification(sessionId);
    useSession.getState().setAccount(await accountApi.me());
    router.replace({ pathname: '/verificacion/estado', params: { verification } });
  });

  return (
    <CaptureScreen
      title={t('kyc.selfieTitle')}
      hint={t('kyc.selfieHint')}
      step={3}
      busy={busy}
      error={error}
      onCapture={() => void run()}
    >
      <Text variant="bodySm" tone="inkMuted" align="center">
        {t('kyc.selfieTips')}
      </Text>
    </CaptureScreen>
  );
}

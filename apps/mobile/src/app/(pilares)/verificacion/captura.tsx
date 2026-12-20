import { router, useLocalSearchParams } from 'expo-router';
import { accountApi } from '@/api/identity';
import { CaptureFlow, FULL_CAPTURE } from '@/features/kyc/CaptureFlow';
import { useSession } from '@/state/session';

/** Documento y prueba de vida (m-nuc-kyc-doc, m-nuc-kyc-selfie); al terminar, el resultado. */
export default function VerificacionCaptura() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const complete = async () => {
    const { verification } = await accountApi.completeVerification(sessionId);
    useSession.getState().setAccount(await accountApi.me());
    router.replace({ pathname: '/verificacion/estado', params: { verification } });
  };
  return <CaptureFlow steps={FULL_CAPTURE} onComplete={complete} />;
}

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CaptureScreen } from '@/features/kyc/CaptureScreen';

/** Foto del documento (m-nuc-kyc-doc): anverso y después reverso. */
export default function VerificacionDocumento() {
  const { t } = useTranslation();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const [side, setSide] = useState<'front' | 'back'>('front');
  const capture = () =>
    side === 'front'
      ? setSide('back')
      : router.push({ pathname: '/verificacion/selfie', params: { sessionId } });

  return (
    <CaptureScreen
      title={t('kyc.docTitle')}
      hint={t(side === 'front' ? 'kyc.docFront' : 'kyc.docBack')}
      step={2}
      onCapture={capture}
    />
  );
}

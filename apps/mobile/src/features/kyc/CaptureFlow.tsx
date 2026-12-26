import { Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useStepBack } from '@/shell/useStepBack';
import { CaptureScreen } from './CaptureScreen';

export type CaptureStep = 'front' | 'back' | 'selfie';

const STEPS = {
  front: { title: 'kyc.docTitle', hint: 'kyc.docFront', dot: 2 },
  back: { title: 'kyc.docTitle', hint: 'kyc.docBack', dot: 2 },
  selfie: { title: 'kyc.selfieTitle', hint: 'kyc.selfieHint', dot: 3 },
} as const;

/** Secuencia de capturas (documento por las dos caras y prueba de vida) y cierre al terminar. */
export function CaptureFlow({
  steps,
  onComplete,
  messages,
  onBack,
}: {
  steps: readonly CaptureStep[];
  onComplete: () => Promise<void>;
  /** Textos propios para los errores de `onComplete`. */
  messages?: Parameters<typeof useAction>[1];
  /** Volver desde la primera; si falta, se sale de la pantalla. */
  onBack?: () => void;
}) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const { run, busy, error } = useAction(onComplete, messages);
  const step = steps[index]!;
  const back = index > 0 ? () => setIndex(index - 1) : onBack;
  useStepBack(!!back, () => back?.());
  const capture = () => (index < steps.length - 1 ? setIndex(index + 1) : void run());

  return (
    <CaptureScreen
      title={t(STEPS[step].title)}
      hint={t(STEPS[step].hint)}
      step={STEPS[step].dot}
      busy={busy}
      error={error}
      onCapture={capture}
      onBack={back}
    >
      {step === 'selfie' ? (
        <Text variant="bodySm" tone="inkMuted" align="center">
          {t('kyc.selfieTips')}
        </Text>
      ) : null}
    </CaptureScreen>
  );
}

export const FULL_CAPTURE: readonly CaptureStep[] = ['front', 'back', 'selfie'];

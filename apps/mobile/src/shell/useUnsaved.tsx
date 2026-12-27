import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from './ConfirmSheet';
import { useStepBack } from './useStepBack';

/**
 * Un formulario con cambios sin guardar: volver pregunta antes de tirarlos. La pantalla pinta
 * `sheet` y sale con `exit` al guardar, que ya no pregunta.
 */
export function useUnsaved(changed: boolean) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const release = useStepBack(changed && !leaving, () => setAsking(true));
  const exit = () => {
    setLeaving(true);
    release();
    router.back();
  };
  const sheet = asking ? (
    <ConfirmSheet
      title={t('common.unsaved.title')}
      text={t('common.unsaved.text')}
      confirmLabel={t('common.unsaved.leave')}
      cancelLabel={t('common.unsaved.stay')}
      danger
      onConfirm={async () => exit()}
      onClose={() => setAsking(false)}
    />
  ) : null;
  return { exit, sheet };
}

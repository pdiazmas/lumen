import type { ModeKey } from '@lumen/contracts';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { useCall } from '@/calls/useCall';

/**
 * Llama a un contacto o grupo (MSG-17). La pantalla de la llamada se abre al momento, con el botón de
 * colgar, y ella misma cuenta si no se ha podido conectar.
 */
export function useStartCall() {
  const { t } = useTranslation();
  const { calls } = useCall();
  const start = useCallback(
    (peerId: string, mode: ModeKey, video: boolean, { replace = false } = {}) => {
      if (!calls) return;
      if (calls.call) return Alert.alert(t('calls.alreadyInCall'));
      void calls.start(peerId, mode, video).catch(() => undefined);
      router[replace ? 'replace' : 'push']('/llamada/actual');
    },
    [calls, t],
  );
  return { start, available: !!calls };
}

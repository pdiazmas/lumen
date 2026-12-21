import type { ModeKey } from '@lumen/contracts';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { useAction } from '@/api/useAction';
import { useCall } from '@/calls/useCall';

/**
 * Llama a un contacto o grupo y abre la pantalla de la llamada (MSG-17). Si no se puede conectar,
 * lo dice: los botones están en la cabecera y no hay sitio para un error en línea.
 */
export function useStartCall() {
  const { t } = useTranslation();
  const { calls } = useCall();
  const start = useAction(async (peerId: string, mode: ModeKey, video: boolean) => {
    if (!calls) throw new Error('Sin llamadas');
    try {
      await calls.start(peerId, mode, video);
    } catch (error) {
      Alert.alert(t('calls.callFailed'));
      throw error;
    }
    router.push('/llamada/actual');
  });
  return { ...start, available: !!calls };
}

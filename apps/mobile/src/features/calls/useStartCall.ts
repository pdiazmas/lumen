import type { ModeKey } from '@lumen/contracts';
import { router } from 'expo-router';
import { useAction } from '@/api/useAction';
import { useCall } from '@/calls/useCall';

/** Llama a un contacto o grupo y abre la pantalla de la llamada (MSG-17). */
export function useStartCall() {
  const { calls } = useCall();
  const start = useAction(async (peerId: string, mode: ModeKey, video: boolean) => {
    if (!calls) throw new Error('Sin llamadas');
    await calls.start(peerId, mode, video);
    router.push('/llamada/actual');
  });
  return { ...start, available: !!calls };
}

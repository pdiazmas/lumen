import type { ModeKey } from '@lumen/contracts';
import { router } from 'expo-router';

export const DATING: ModeKey = 'dating';

/** Abre el chat cifrado de Citas con un match. */
export const openDatingChat = (peerId: string) =>
  router.replace({ pathname: '/mensajes/[id]', params: { id: peerId, modo: DATING } });

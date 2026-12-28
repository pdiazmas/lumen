import type { ModeKey } from '@lumen/contracts';
import { router } from 'expo-router';

export const DATING: ModeKey = 'dating';

/** Abre el chat cifrado de Citas con un match, o vuelve a él si ya está abierto. */
export const openDatingChat = (peerId: string) =>
  router.dismissTo({ pathname: '/mensajes/[id]', params: { id: peerId, modo: DATING } });

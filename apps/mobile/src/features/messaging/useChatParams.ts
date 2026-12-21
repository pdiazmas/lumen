import { IdSchema, ModeKeySchema, type ModeKey } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';

/** Contacto y modo de la ruta, validados: un enlace manipulado no abre nada. */
export function useChatParams(): { peerId: string | null; mode: ModeKey } {
  const { id, modo } = useLocalSearchParams<{ id?: string; modo?: string }>();
  const peer = IdSchema.safeParse(id);
  const mode = ModeKeySchema.safeParse(modo);
  return { peerId: peer.success ? peer.data : null, mode: mode.success ? mode.data : 'social' };
}

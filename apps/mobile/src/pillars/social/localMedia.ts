import { mediaUrl } from './mediaUrl';
import { useSession } from '@/state/session';

/** Dirección de una foto, portada o vídeo con la sesión en la cabecera (nunca en la dirección). */
export function useMediaSource(id: string, poster = false) {
  const token = useSession((s) => s.tokens?.accessToken);
  return {
    uri: mediaUrl(id, poster),
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  };
}

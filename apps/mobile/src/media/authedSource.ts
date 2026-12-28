import { useSession } from '@/state/session';

/** Foto, vídeo o audio pedido con la sesión en la cabecera (nunca en la dirección). */
export function useAuthedSource(url: string) {
  const token = useSession((s) => s.tokens?.accessToken);
  return { uri: url, headers: token ? { Authorization: `Bearer ${token}` } : undefined };
}

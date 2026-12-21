import { API_URL } from '@/api/client';
import { useAuthedSource } from '@/media/authedSource';

/** Ruta de una foto, de un vídeo o de su portada. */
export const mediaUrl = (id: string, poster = false) =>
  `${API_URL}/v1/social/media/${encodeURIComponent(id)}${poster ? '/poster' : ''}`;

/** Foto, portada o vídeo de Social con la sesión. */
export const useMediaSource = (id: string, poster = false) => useAuthedSource(mediaUrl(id, poster));

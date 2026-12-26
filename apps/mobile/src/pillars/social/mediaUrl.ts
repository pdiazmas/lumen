import { API_URL } from '@/api/client';
import { useAuthedSource } from '@/media/authedSource';

/** Portada: la miniatura, o a tamaño completo para llenar la pantalla. */
export type Poster = boolean | 'completa';

/** Ruta de una foto, de un vídeo o de su portada. */
export const mediaUrl = (id: string, poster: Poster = false) =>
  `${API_URL}/v1/social/media/${encodeURIComponent(id)}${poster ? '/poster' : ''}${
    poster === 'completa' ? '?tamano=completa' : ''
  }`;

/** Foto, portada o vídeo de Social con la sesión. */
export const useMediaSource = (id: string, poster: Poster = false) =>
  useAuthedSource(mediaUrl(id, poster));

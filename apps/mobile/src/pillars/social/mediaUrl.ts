import { API_URL } from '@/api/client';

/** Ruta de una foto, de un vídeo o de su portada. */
export const mediaUrl = (id: string, poster = false) =>
  `${API_URL}/v1/social/media/${encodeURIComponent(id)}${poster ? '/poster' : ''}`;

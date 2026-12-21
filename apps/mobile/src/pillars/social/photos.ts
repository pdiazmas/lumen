import { POST_MEDIA_MAX, type Media, type VideoUploadQuery } from '@lumen/contracts';
import * as ImagePicker from 'expo-image-picker';
import { encodePhoto, pickPhotos as pickLocalPhotos, type LocalPhoto } from '@/media/photos';
import { postsApi } from './api';

export type { LocalPhoto } from '@/media/photos';

/** Abre la galería para elegir fotos de una publicación (m-soc-crear). */
export const pickPhotos = (limit = POST_MEDIA_MAX) => pickLocalPhotos(limit);

/** Limpia la foto en el móvil y la sube; el servidor la limpia otra vez (SEC-31). */
export const uploadPhoto = async (photo: LocalPhoto): Promise<Media> =>
  postsApi.uploadPhoto(await encodePhoto(photo), photo.filter);

/** Vídeo elegido o grabado en el móvil, aún sin subir. */
export interface LocalVideo {
  uri: string;
  durationMs: number;
}

/** Elige un vídeo de la galería. Sin permiso devuelve null; si se cancela, undefined. */
export async function pickVideo(): Promise<LocalVideo | null | undefined> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
  const asset = result.assets?.[0];
  if (result.canceled || !asset) return undefined;
  return { uri: asset.uri, durationMs: asset.duration ?? 0 };
}

/** Sube el vídeo tal cual: el servidor lo recorta, aplica el filtro y quita los metadatos. */
export async function uploadVideo(video: LocalVideo, trim: VideoUploadQuery): Promise<Media> {
  const blob = await (await fetch(video.uri)).blob();
  return postsApi.uploadVideo(blob, trim);
}

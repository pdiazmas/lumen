import { POST_MEDIA_MAX, type Media } from '@lumen/contracts';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { postsApi } from './api';

/** Foto elegida en el móvil, aún sin subir. */
export interface LocalPhoto {
  uri: string;
  width: number;
  height: number;
}

const MAX_SIDE = 2048;

/** Abre la galería para elegir fotos (m-soc-crear). Sin permiso devuelve null; si se cancela, []. */
export async function pickPhotos(limit = POST_MEDIA_MAX): Promise<LocalPhoto[] | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    exif: false,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.map(({ uri, width, height }) => ({ uri, width, height }));
}

/**
 * Vuelve a codificar la foto en el móvil (sin EXIF ni ubicación, como máximo 2048 px) y la sube.
 * El servidor la limpia otra vez: así nada depende solo del cliente (SEC-31).
 */
export async function uploadPhoto(photo: LocalPhoto): Promise<Media> {
  const context = ImageManipulator.manipulate(photo.uri);
  const longest = Math.max(photo.width, photo.height);
  if (longest > MAX_SIDE) {
    const scale = MAX_SIDE / longest;
    context.resize({
      width: Math.round(photo.width * scale),
      height: Math.round(photo.height * scale),
    });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  const blob = await (await fetch(saved.uri)).blob();
  return postsApi.uploadPhoto(blob);
}

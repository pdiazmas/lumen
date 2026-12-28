import { MAX_ATTACHMENT_BYTES } from '@lumen/contracts';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { videoMs } from '@/media/videoMs';
import { askPermission } from '@/shell/permission';
import type { OutgoingFile } from './runtime';
import { EmptyFileError } from './sendFailure';

/** Sin «alta calidad», las fotos se reducen y los archivos tienen un tope más bajo (MSG-09). */
const STANDARD_MAX_BYTES = 100 * 1024 * 1024;
const STANDARD_MAX_SIDE = 1600;

export class FileTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super('Archivo demasiado grande');
  }
}

const maxBytes = (hd: boolean) => (hd ? MAX_ATTACHMENT_BYTES : STANDARD_MAX_BYTES);

function checkSize(size: number, hd: boolean) {
  if (!size) throw new EmptyFileError();
  if (size > maxBytes(hd)) throw new FileTooLargeError(maxBytes(hd));
}

/**
 * Vuelve a codificar la foto en el móvil: así no sale ni la ubicación ni ningún otro metadato
 * EXIF (SEC-31). El servidor no puede limpiarla porque solo ve bytes cifrados.
 */
async function cleanImage(asset: ImagePicker.ImagePickerAsset, hd: boolean): Promise<OutgoingFile> {
  const context = ImageManipulator.manipulate(asset.uri);
  const longest = Math.max(asset.width, asset.height);
  if (!hd && longest > STANDARD_MAX_SIDE) {
    const scale = STANDARD_MAX_SIDE / longest;
    context.resize({
      width: Math.round(asset.width * scale),
      height: Math.round(asset.height * scale),
    });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: hd ? 0.95 : 0.75 });
  // La original lleva la ubicación: la copia que hizo el selector no se queda en el móvil (PRI-06).
  const picked = new File(asset.uri);
  if (asset.uri.startsWith(Paths.cache.uri) && picked.exists) picked.delete();
  checkSize(new File(saved.uri).size, hd);
  return {
    uri: saved.uri,
    type: 'image',
    mime: 'image/jpeg',
    width: saved.width,
    height: saved.height,
  };
}

function toOutgoing(asset: ImagePicker.ImagePickerAsset, hd: boolean): Promise<OutgoingFile> {
  if (asset.type !== 'video') return cleanImage(asset, hd);
  checkSize(asset.fileSize ?? new File(asset.uri).size, hd);
  return Promise.resolve({
    uri: asset.uri,
    type: 'video',
    mime: asset.mimeType ?? 'video/mp4',
    width: asset.width,
    height: asset.height,
    ...(asset.duration ? { durationMs: videoMs(asset) } : {}),
  });
}

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images', 'videos'],
  exif: false,
  quality: 1,
};

/** Cuánto puede estar abierto un selector antes de que salir de la app vuelva a contar como salir. */
const PICKER_MAX_MS = 5 * 60_000;
let pickingSince: number | null = null;

/** En Android la cámara y la galería son otra pantalla del sistema: no es que se deje la app. */
export const isPicking = (now = Date.now()) =>
  pickingSince !== null && now - pickingSince < PICKER_MAX_MS;

async function picking<T>(open: () => Promise<T>): Promise<T> {
  pickingSince = Date.now();
  try {
    return await open();
  } finally {
    pickingSince = null;
  }
}

async function firstAsset(result: ImagePicker.ImagePickerResult, hd: boolean) {
  return result.canceled || !result.assets[0] ? null : toOutgoing(result.assets[0], hd);
}

export async function pickFromGallery(hd: boolean): Promise<OutgoingFile | null> {
  return firstAsset(await picking(() => ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS)), hd);
}

export async function takePhoto(hd: boolean): Promise<OutgoingFile | null> {
  if (!(await askPermission(ImagePicker.requestCameraPermissionsAsync))) return null;
  return firstAsset(await picking(() => ImagePicker.launchCameraAsync(PICKER_OPTIONS)), hd);
}

export async function pickDocument(hd: boolean): Promise<OutgoingFile | null> {
  const picked = await picking(() => File.pickFileAsync());
  if (picked.canceled) return null;
  const file = picked.result;
  checkSize(file.size, hd);
  return {
    uri: file.uri,
    type: 'file',
    mime: /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : 'application/octet-stream',
    name: file.name.slice(-255),
  };
}

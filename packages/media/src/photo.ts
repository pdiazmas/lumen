import { LumenError, type Filter } from '@lumen/contracts';
import sharp from 'sharp';
import { lightQueue, MediaUnavailableError } from './queue';

const MAX_SIDE = 2048;
/** Un tercio de la pantalla de un móvil grande: lo que mide una foto en una cuadrícula. */
const THUMBNAIL_SIDE = 480;
/** 24 MP: de sobra para una foto de móvil y lejos de una imagen hecha para agotar memoria (SEG-53). */
const MAX_INPUT_PIXELS = 24_000_000;
const ACCEPTED = new Set(['jpeg', 'png', 'webp']);

/** Filtros de foto con sharp (m-soc-camara). */
export function photoFilter(image: sharp.Sharp, filter: Filter): sharp.Sharp {
  switch (filter) {
    case 'calido':
      return image.modulate({ saturation: 1.1 }).tint({ r: 255, g: 226, b: 196 });
    case 'mono':
      return image.grayscale();
    case 'grano':
      return image.linear(0.95, 6).sharpen({ sigma: 1.5 });
    case 'noche':
      return image.modulate({ brightness: 0.85, saturation: 0.6 }).tint({ r: 205, g: 215, b: 255 });
    default:
      return image;
  }
}

async function encode(input: Buffer, filter: Filter) {
  const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
  const { format } = await image.metadata();
  if (!format || !ACCEPTED.has(format)) throw new LumenError('VALIDATION_FAILED');
  return photoFilter(image.rotate(), filter)
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
}

/**
 * Vuelve a codificar la foto: aplica la orientación y el filtro, la limita a 2048 px y la guarda
 * como JPEG sin ningún metadato (ni ubicación ni cámara, SEC-31). Lo que no es una imagen válida
 * se rechaza.
 */
export async function cleanPhoto(input: Buffer, filter: Filter = 'normal') {
  try {
    return await lightQueue(() => encode(input, filter));
  } catch (error) {
    const known = error instanceof LumenError || error instanceof MediaUnavailableError;
    throw known ? error : new LumenError('VALIDATION_FAILED');
  }
}

/** Miniatura de una foto ya limpia: su lado corto mide 480 px, para llenar un cuadrado. */
export const thumbnail = (photo: Buffer): Promise<Buffer> =>
  lightQueue(() =>
    sharp(photo)
      .resize({
        width: THUMBNAIL_SIDE,
        height: THUMBNAIL_SIDE,
        fit: 'outside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer(),
  );

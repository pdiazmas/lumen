import { LumenError, type Filter } from '@lumen/contracts';
import sharp from 'sharp';

const MAX_SIDE = 2048;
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

/**
 * Vuelve a codificar la foto: aplica la orientación y el filtro, la limita a 2048 px y la guarda
 * como JPEG sin ningún metadato (ni ubicación ni cámara, SEC-31). Lo que no es una imagen válida
 * se rechaza.
 */
export async function cleanPhoto(input: Buffer, filter: Filter = 'normal') {
  try {
    const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const { format } = await image.metadata();
    if (!format || !ACCEPTED.has(format)) throw new LumenError('VALIDATION_FAILED');
    return await photoFilter(image.rotate(), filter)
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw error instanceof LumenError ? error : new LumenError('VALIDATION_FAILED');
  }
}

/** El lado mayor de la versión para listas: nítida en una tarjeta de media pantalla. */
const SMALL_SIDE = 640;

/** Una versión pequeña de una foto ya limpia: pesa unas seis veces menos en las listas. */
export const smallPhoto = (clean: Buffer): Promise<Buffer> =>
  sharp(clean)
    .resize({ width: SMALL_SIDE, height: SMALL_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();

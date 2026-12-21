import type { ByteRange } from '@lumen/contracts';
import type { Readable } from 'node:stream';

/** Lo que el servidor necesita para enviar una foto, un vídeo o un audio. */
export interface OpenedMedia {
  stream: Readable;
  contentType: string;
  size: number;
  /** El trozo servido, si se pidió uno válido. */
  range: ByteRange | null;
}

/** Recorta el trozo pedido al tamaño real; fuera de rango, null (se sirve entero). */
export function clampRange(range: ByteRange | undefined, size: number): ByteRange | null {
  if (!range || !size || range.start >= size || range.start > range.end) return null;
  return { start: range.start, end: Math.min(range.end, size - 1) };
}

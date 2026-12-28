import type { ByteRange } from '@lumen/contracts';

/** Recorta el trozo pedido al tamaño real; fuera de rango, null (se sirve entero). */
export function clampRange(range: ByteRange | undefined, size: number): ByteRange | null {
  if (!range || !size || range.start >= size || range.start > range.end) return null;
  return { start: range.start, end: Math.min(range.end, size - 1) };
}

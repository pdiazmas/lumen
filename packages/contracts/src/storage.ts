import type { Readable } from 'node:stream';

/** Trozo de un objeto, con los dos extremos incluidos (cabecera HTTP Range). */
export interface ByteRange {
  start: number;
  end: number;
}

/** Un archivo abierto para enviarlo: entero, o el trozo que se pidió. */
export interface OpenedMedia {
  stream: Readable;
  contentType: string;
  size: number;
  /** El trozo servido, si se pidió uno válido. */
  range: ByteRange | null;
}

/** Almacén de objetos (S3 portable) que comparten los pilares del servidor. */
export interface BlobStore {
  put(key: string, body: Readable, maxBytes: number): Promise<number>;
  get(key: string, range?: ByteRange): Promise<Readable>;
  delete(key: string): Promise<void>;
}

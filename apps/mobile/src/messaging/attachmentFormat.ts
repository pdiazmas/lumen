import type { AttachmentPointer, ErrorCode } from '@lumen/contracts';
import { STREAM_CHUNK_BYTES, streamCipherChunkBytes, streamHeaderBytes } from '@lumen/crypto';
import { ApiError } from '@/api/client';

/** Envío y recepción de adjuntos cifrados: en el móvil con archivos; en el navegador, con IndexedDB. */
export interface AttachmentFiles {
  /** Copia el archivo a un sitio que el sistema no vacía, hasta que salga. Devuelve la ruta. */
  keep(uri: string): Promise<string>;
  /** Dónde está ahora esa copia: iOS cambia la carpeta de la app al actualizarla (ADJ2-04). */
  locate(uri: string): string;
  /** Borra esa copia: se ha descartado. */
  release(uri: string): Promise<void>;
  /** Ya se ha subido: la copia pasa a ser el archivo abierto de ese adjunto. */
  adopt(uri: string, pointer: AttachmentPointer): Promise<void>;
  /** Al arrancar: borra lo que quedó a medias y las copias que ya no espera nadie. */
  sweep(waiting: string[]): Promise<void>;
  /** Cifra el archivo en el móvil y sube solo los bytes cifrados. */
  upload(uri: string): Promise<{ id: string; key: string; size: number }>;
  /**
   * Baja, descifra y guarda en la caché. Devuelve la ruta local. Lo de una sola vez va aparte: si la
   * app se cierra con ello delante, se borra al volver a abrirla.
   */
  download(pointer: AttachmentPointer, options?: { once?: boolean }): Promise<string>;
  /** La ruta local si ya se ha abierto antes; null si habría que bajarlo. */
  opened(pointer: AttachmentPointer): string | null;
  /** Borra la copia descifrada del móvil (temporales y de una sola vez). */
  remove(pointer: AttachmentPointer): Promise<void>;
}

export const ATTACHMENTS_PATH = '/v1/messaging/attachments';

/** Lo que hay que distinguir de una respuesta sin cuerpo: la sesión, el ritmo y el tamaño. */
const CODES: Record<number, ErrorCode> = {
  401: 'UNAUTHENTICATED',
  404: 'NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};
export const statusError = (status: number, message: string) =>
  new ApiError(CODES[status] ?? 'INTERNAL', message, status);

/**
 * La bajada nativa solo da el código HTTP dentro del mensaje («response has status 401»). Un 401
 * tiene que llegar como sesión caducada para que withSession renueve el token y lo intente otra vez.
 */
export function downloadError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const status = /status:? (\d{3})/.exec(String(error))?.[1];
  if (status) return statusError(Number(status), 'No se ha podido bajar el archivo');
  return new ApiError('NETWORK', 'Sin conexión');
}

/** Extensión por tipo: los reproductores de iOS no abren un archivo que no la tiene. */
const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
};

/** Nombre que se ve al compartir un adjunto sin nombre propio. */
const DEFAULT_NAMES: Record<AttachmentPointer['type'], string> = {
  image: 'LUMEN foto',
  video: 'LUMEN video',
  voice: 'LUMEN nota de voz',
  file: 'LUMEN archivo',
};

/**
 * Nombre del archivo descifrado: legible (iOS lo usa de título al compartir), sin rutas ni
 * caracteres raros y con extensión. Cada adjunto va en su carpeta, así que no hace falta el id.
 */
export function cacheName(pointer: Pick<AttachmentPointer, 'name' | 'mime' | 'type'>) {
  // Sin puntos al principio: «..» o «.oculto» no pueden salir de la carpeta ni esconderse.
  const clean = (pointer.name ?? '')
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, '_')
    .replace(/^[. ]+/, '')
    .slice(-80);
  const name = clean || DEFAULT_NAMES[pointer.type];
  const extension = EXTENSIONS[pointer.mime];
  return /\.\w{1,5}$/.test(name) || !extension ? name : `${name}.${extension}`;
}

/** Lo que ocupa cifrado un archivo de ese tamaño. */
export const sealedSize = (size: number) =>
  streamHeaderBytes() +
  size +
  Math.max(1, Math.ceil(size / STREAM_CHUNK_BYTES)) *
    (streamCipherChunkBytes() - STREAM_CHUNK_BYTES);

const downloads = new Map<string, Promise<string>>();
/** Un chat con muchas fotos no las pide todas a la vez: el servidor corta a partir de veinte. */
const MAX_DOWNLOADS = 5;
let downloading = 0;
const queued: (() => void)[] = [];

async function inTurn<T>(run: () => Promise<T>): Promise<T> {
  if (downloading >= MAX_DOWNLOADS) await new Promise<void>((go) => queued.push(go));
  else downloading += 1;
  try {
    return await run();
  } finally {
    // El hueco pasa al siguiente sin soltarlo.
    const next = queued.shift();
    if (next) next();
    else downloading -= 1;
  }
}

/** Baja un adjunto una sola vez aunque se pida desde varios sitios, y sin pasar del tope. */
export function downloadOnce(id: string, run: () => Promise<string>): Promise<string> {
  const running = downloads.get(id);
  if (running) return running;
  const download = inTurn(run).finally(() => downloads.delete(id));
  downloads.set(id, download);
  return download;
}

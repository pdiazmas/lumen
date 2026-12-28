import {
  AttachmentUploadResponseSchema,
  type AttachmentPointer,
  type ErrorCode,
} from '@lumen/contracts';
import {
  generateKey,
  initCrypto,
  STREAM_CHUNK_BYTES,
  streamCipherChunkBytes,
  streamDecryptor,
  streamEncryptor,
  streamHeaderBytes,
  uuidv7,
  type StreamDecryptor,
} from '@lumen/crypto';
import { fromBase64, toBase64 } from '@lumen/messaging/client';
import { Directory, File, FileMode, Paths, UploadType, type FileHandle } from 'expo-file-system';
import { API_URL, ApiError } from '@/api/client';
import { withSession } from '@/state/session';
import { EmptyFileError } from './sendFailure';

/** Envío y recepción de adjuntos cifrados: en la app con archivos; en las pruebas, en memoria. */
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

const PATH = '/v1/messaging/attachments';
const cacheDir = () => {
  const dir = new Directory(Paths.cache, 'adjuntos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
};

/** Archivos por enviar. Fuera de la caché: sin conexión pueden esperar días. */
const outgoingDir = () => {
  const dir = new Directory(Paths.document, 'salida');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
};

const PICKED = ['Audio', 'Camera', 'DocumentPicker', 'ImageManipulator', 'ImagePicker'];

/** Al cerrar sesión no queda en el móvil ningún archivo de los chats, abierto o por enviar. */
export function wipeAttachmentFiles(): void {
  for (const dir of [cacheDir(), outgoingDir()]) dir.delete();
  // Los originales que dejan la grabadora, el selector y el recorte de fotos (PRI2-11).
  for (const name of PICKED) {
    const dir = new Directory(Paths.cache, name);
    if (dir.exists) dir.delete();
  }
}

/** Lo que hay que distinguir de una respuesta sin cuerpo: la sesión, el ritmo y el tamaño. */
const CODES: Record<number, ErrorCode> = {
  401: 'UNAUTHENTICATED',
  404: 'NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};
const statusError = (status: number, message: string) =>
  new ApiError(CODES[status] ?? 'INTERNAL', message, status);

/**
 * La cámara, la galería y la grabadora dejan sus archivos en la caché. Los adjuntos abiertos también
 * viven en ella, pero son de su mensaje: reenviarlos no los borra (R3A-03).
 */
const isTemporary = (uri: string) =>
  PICKED.some((name) => uri.startsWith(new Directory(Paths.cache, name).uri));
const keptFile = (uri: string) => new File(outgoingDir(), Paths.basename(uri));
/** Trabajo a medias en la caché: si la app se cierra, no lo recoge nadie. */
const WORKING = /^(subida|bajada|abriendo|una-vez)-/;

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

/** Lee un archivo entero por trozos. El último trozo se marca como final. */
async function pipeChunks(
  source: FileHandle,
  chunkBytes: number,
  onChunk: (chunk: Uint8Array, last: boolean) => Promise<void>,
) {
  let current = await source.readBytes(chunkBytes);
  for (;;) {
    const next =
      current.length === chunkBytes ? await source.readBytes(chunkBytes) : new Uint8Array();
    const last = next.length === 0;
    await onChunk(current, last);
    if (last) return;
    current = next;
  }
}

/** Extensión por tipo: los reproductores de iOS no abren un archivo que no la tiene. */
const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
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
const sealedSize = (size: number) =>
  streamHeaderBytes() +
  size +
  Math.max(1, Math.ceil(size / STREAM_CHUNK_BYTES)) *
    (streamCipherChunkBytes() - STREAM_CHUNK_BYTES);

const plainFile = (pointer: AttachmentPointer, once = false) => {
  const dir = new Directory(cacheDir(), `${once ? 'una-vez-' : ''}${pointer.id}`);
  if (!dir.exists) dir.create();
  return new File(dir, cacheName(pointer));
};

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

/** Baja un adjunto, lo descifra y devuelve su ruta; si ya estaba, solo la ruta. */
async function fetchPlain(pointer: AttachmentPointer, once?: boolean): Promise<string> {
  const plain = plainFile(pointer, once);
  if (plain.exists) return plain.uri;
  await initCrypto();
  const sealed = new File(cacheDir(), `bajada-${pointer.id}`);
  // El tamaño lo dice quien envía: si llega más de lo anunciado, se corta (SEC2-11).
  const limit = sealedSize(pointer.size);
  const abort = new AbortController();
  await withSession((token) =>
    File.downloadFileAsync(`${API_URL}${PATH}/${pointer.id}`, sealed, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
      signal: abort.signal,
      onProgress: ({ bytesWritten }) => bytesWritten > limit && abort.abort(),
    }).catch((error: unknown) => {
      throw abort.signal.aborted ? new Error('Archivo dañado') : downloadError(error);
    }),
  );
  if (sealed.size !== limit) {
    sealed.delete();
    throw new Error('Archivo dañado');
  }
  const source = sealed.open(FileMode.ReadOnly);
  // Se descifra aparte y se mueve al final: si la app se cierra a medias no queda un archivo
  // cortado que la próxima vez pase por bueno (ROB-23).
  const partial = new File(cacheDir(), `abriendo-${pointer.id}`);
  partial.create({ overwrite: true });
  const target = partial.open(FileMode.WriteOnly);
  let dec: StreamDecryptor | null = null;
  try {
    const opened = streamDecryptor(
      fromBase64(pointer.key),
      await source.readBytes(streamHeaderBytes()),
    );
    dec = opened;
    let finished = false;
    await pipeChunks(source, streamCipherChunkBytes(), async (chunk, last) => {
      const out = opened.pull(chunk);
      if (out.last !== last) throw new Error('Archivo dañado');
      finished = out.last;
      await target.writeBytes(out.data);
    });
    if (!finished) throw new Error('Archivo dañado');
  } catch (error) {
    target.close();
    partial.delete();
    throw error;
  } finally {
    dec?.close();
    source.close();
    target.close();
    sealed.delete();
  }
  await partial.move(plain);
  return plain.uri;
}

export const nativeAttachmentFiles: AttachmentFiles = {
  async keep(uri) {
    const source = new File(uri);
    const { size } = source;
    if (!source.exists || !size) throw new EmptyFileError();
    const kept = new File(outgoingDir(), `${uuidv7()}${source.extension}`);
    await source.copy(kept);
    if (kept.size !== size) {
      kept.delete();
      throw new Error('Copia incompleta');
    }
    if (isTemporary(uri)) source.delete();
    return kept.uri;
  },

  locate: (uri) => keptFile(uri).uri,

  async release(uri) {
    const kept = keptFile(uri);
    if (kept.exists) kept.delete();
  },

  async adopt(uri, pointer) {
    await keptFile(uri).move(plainFile(pointer), { overwrite: true });
  },

  async sweep(waiting) {
    const wanted = new Set(waiting.map((uri) => Paths.basename(uri)));
    for (const file of outgoingDir().list()) if (!wanted.has(file.name)) file.delete();
    for (const file of cacheDir().list()) if (WORKING.test(file.name)) file.delete();
  },

  async upload(uri) {
    await initCrypto();
    const key = generateKey();
    const sealed = new File(cacheDir(), `subida-${uuidv7()}`);
    sealed.create();
    const kept = keptFile(uri);
    const source = kept.open(FileMode.ReadOnly);
    const target = sealed.open(FileMode.WriteOnly);
    const enc = streamEncryptor(key);
    try {
      await target.writeBytes(enc.header);
      await pipeChunks(source, STREAM_CHUNK_BYTES, (chunk, last) =>
        target.writeBytes(enc.push(chunk, last)),
      );
      const { size } = kept;
      const result = await withSession(async (token) => {
        const res = await sealed
          .upload(`${API_URL}${PATH}`, {
            httpMethod: 'PUT',
            uploadType: UploadType.BINARY_CONTENT,
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream',
            },
          })
          .catch(() => {
            // La subida nativa solo lanza si no ha habido respuesta: queda pendiente y se repite.
            throw new ApiError('NETWORK', 'Sin conexión');
          });
        if (res.status >= 400) {
          throw statusError(res.status, 'No se ha podido enviar el archivo');
        }
        return AttachmentUploadResponseSchema.parse(JSON.parse(res.body));
      });
      return { id: result.id, key: toBase64(key), size };
    } finally {
      enc.close();
      source.close();
      target.close();
      sealed.delete();
    }
  },

  async remove(pointer) {
    for (const once of [false, true]) {
      const { parentDirectory } = plainFile(pointer, once);
      if (parentDirectory.exists) parentDirectory.delete();
    }
  },

  opened(pointer) {
    const plain = plainFile(pointer);
    return plain.exists ? plain.uri : null;
  },

  download(pointer, { once } = {}) {
    // La misma foto pedida desde dos sitios a la vez se baja una vez.
    const running = downloads.get(pointer.id);
    if (running) return running;
    const download = inTurn(() => fetchPlain(pointer, once)).finally(() =>
      downloads.delete(pointer.id),
    );
    downloads.set(pointer.id, download);
    return download;
  },
};

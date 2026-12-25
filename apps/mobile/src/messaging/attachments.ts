import { AttachmentUploadResponseSchema, type AttachmentPointer } from '@lumen/contracts';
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

/** Envío y recepción de adjuntos cifrados: en la app con archivos; en las pruebas, en memoria. */
export interface AttachmentFiles {
  /** Copia el archivo a un sitio que el sistema no vacía, hasta que salga. Devuelve la ruta. */
  keep(uri: string): Promise<string>;
  /** Borra esa copia: ya se ha subido o se ha descartado. */
  release(uri: string): Promise<void>;
  /** Cifra el archivo en el móvil y sube solo los bytes cifrados. */
  upload(uri: string): Promise<{ id: string; key: string; size: number }>;
  /** Baja, descifra y guarda en la caché. Devuelve la ruta local. */
  download(pointer: AttachmentPointer): Promise<string>;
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

/** Al cerrar sesión no queda en el móvil ningún archivo de los chats, abierto o por enviar. */
export function wipeAttachmentFiles(): void {
  for (const dir of [cacheDir(), outgoingDir()]) dir.delete();
}

const unauthorized = (status: number) => {
  if (status === 401) throw new ApiError('UNAUTHENTICATED', 'Sesión caducada', 401);
  if (status >= 400) throw new ApiError('INTERNAL', 'No se ha podido enviar el archivo', status);
};

/**
 * La bajada nativa solo da el código HTTP dentro del mensaje («response has status 401»). Un 401
 * tiene que llegar como sesión caducada para que withSession renueve el token y lo intente otra vez.
 */
export function downloadError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const status = /status:? (\d{3})/.exec(String(error))?.[1];
  if (status === '401') return new ApiError('UNAUTHENTICATED', 'Sesión caducada', 401);
  if (status) return new ApiError('INTERNAL', 'No se ha podido bajar el archivo', Number(status));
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
    .replace(/[^\w .-]+/g, '_')
    .replace(/^[. ]+/, '')
    .slice(-80);
  const name = clean || DEFAULT_NAMES[pointer.type];
  const extension = EXTENSIONS[pointer.mime];
  return /\.\w{1,5}$/.test(name) || !extension ? name : `${name}.${extension}`;
}

const plainFile = (pointer: AttachmentPointer) => {
  const dir = new Directory(cacheDir(), pointer.id);
  if (!dir.exists) dir.create();
  return new File(dir, cacheName(pointer));
};

export const nativeAttachmentFiles: AttachmentFiles = {
  async keep(uri) {
    const source = new File(uri);
    const kept = new File(outgoingDir(), `${uuidv7()}${source.extension}`);
    source.copy(kept);
    return kept.uri;
  },

  async release(uri) {
    const kept = new File(uri);
    if (kept.exists) kept.delete();
  },

  async upload(uri) {
    await initCrypto();
    const key = generateKey();
    const sealed = new File(cacheDir(), `subida-${uuidv7()}`);
    sealed.create();
    const source = new File(uri).open(FileMode.ReadOnly);
    const target = sealed.open(FileMode.WriteOnly);
    const enc = streamEncryptor(key);
    try {
      await target.writeBytes(enc.header);
      await pipeChunks(source, STREAM_CHUNK_BYTES, (chunk, last) =>
        target.writeBytes(enc.push(chunk, last)),
      );
      const size = new File(uri).size;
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
        unauthorized(res.status);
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
    const plain = plainFile(pointer);
    if (plain.exists) plain.delete();
  },

  async download(pointer) {
    const plain = plainFile(pointer);
    if (plain.exists) return plain.uri;
    await initCrypto();
    const sealed = new File(cacheDir(), `bajada-${pointer.id}`);
    await withSession((token) =>
      File.downloadFileAsync(`${API_URL}${PATH}/${pointer.id}`, sealed, {
        headers: { Authorization: `Bearer ${token}` },
        idempotent: true,
      }).catch((error: unknown) => {
        throw downloadError(error);
      }),
    );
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
    partial.move(plain);
    return plain.uri;
  },
};

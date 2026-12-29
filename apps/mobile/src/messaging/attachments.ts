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
import {
  ATTACHMENTS_PATH as PATH,
  cacheName,
  downloadError,
  downloadOnce,
  sealedSize,
  statusError,
  type AttachmentFiles,
} from './attachmentFormat';
import { EmptyFileError } from './sendFailure';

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

/**
 * La cámara, la galería y la grabadora dejan sus archivos en la caché. Los adjuntos abiertos también
 * viven en ella, pero son de su mensaje: reenviarlos no los borra (R3A-03).
 */
const isTemporary = (uri: string) =>
  PICKED.some((name) => uri.startsWith(new Directory(Paths.cache, name).uri));
const keptFile = (uri: string) => new File(outgoingDir(), Paths.basename(uri));
/** Trabajo a medias en la caché: si la app se cierra, no lo recoge nadie. */
const WORKING = /^(subida|bajada|abriendo|una-vez)-/;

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

const plainFile = (pointer: AttachmentPointer, once = false) => {
  const dir = new Directory(cacheDir(), `${once ? 'una-vez-' : ''}${pointer.id}`);
  if (!dir.exists) dir.create();
  return new File(dir, cacheName(pointer));
};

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

export const attachmentFiles: AttachmentFiles = {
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

  // La misma foto pedida desde dos sitios a la vez se baja una vez.
  download: (pointer, { once } = {}) => downloadOnce(pointer.id, () => fetchPlain(pointer, once)),
};

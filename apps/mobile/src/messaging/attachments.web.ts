import {
  AttachmentUploadResponseSchema,
  parseResponse,
  type AttachmentPointer,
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
} from '@lumen/crypto';
import { fromBase64, toBase64, utf8Decode } from '@lumen/messaging/client';
import { requestBytes } from '@/api/client';
import { withSession } from '@/state/session';
import {
  ATTACHMENTS_PATH as PATH,
  downloadOnce,
  sealedSize,
  type AttachmentFiles,
} from './attachmentFormat';
import { chatFiles } from './localStore.web';
import { EmptyFileError } from './sendFailure';

/** Los archivos por enviar, entre los guardados. */
const WAITING = 'salida:';
/** Lo guardado puede llegar a ocupar esta parte de lo que deja el navegador; lo demás es para los chats. */
const MAX_USAGE = 0.5;
/** Tipos que se pueden abrir en la página. Cualquier otro (HTML, SVG) podría ejecutar código con la sesión. */
const VIEWABLE = /^(image\/(jpeg|png|webp|gif|heic)|audio\/[\w.+-]+|video\/[\w.+-]+)$/;

/** Los archivos descifrados: solo en la memoria de esta pestaña. Por adjunto, o por copia en salida. */
const urls = new Map<string, string>();

function show(id: string, plain: Blob): string {
  const url = URL.createObjectURL(plain);
  urls.set(id, url);
  return url;
}

function forget(id: string): void {
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
}

/** Al cerrar sesión no queda ningún archivo a la vista. Los cifrados se van con la base. */
export function wipeAttachmentFiles(): void {
  for (const id of [...urls.keys()]) forget(id);
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
/** Por trozos: el navegador puede llevar a disco lo que no cabe en memoria. */
const chunksOf = (size: number, chunk: number) =>
  Array.from({ length: Math.max(1, Math.ceil(size / chunk)) }, (_, i) => i * chunk);

async function seal(plain: Blob, key: Uint8Array): Promise<Blob> {
  const enc = streamEncryptor(key);
  const parts = [enc.header];
  try {
    for (const at of chunksOf(plain.size, STREAM_CHUNK_BYTES)) {
      const end = at + STREAM_CHUNK_BYTES;
      parts.push(enc.push(await bytesOf(plain.slice(at, end)), end >= plain.size));
    }
  } finally {
    enc.close();
  }
  return new Blob(parts as BlobPart[]);
}

async function unseal(sealed: Blob, key: Uint8Array, mime: string): Promise<Blob> {
  const header = streamHeaderBytes();
  const chunk = streamCipherChunkBytes();
  const body = sealed.slice(header);
  const dec = streamDecryptor(key, await bytesOf(sealed.slice(0, header)));
  const parts: Uint8Array[] = [];
  try {
    for (const at of chunksOf(body.size, chunk)) {
      const { data, last } = dec.pull(await bytesOf(body.slice(at, at + chunk)));
      if (last !== at + chunk >= body.size) throw new Error('Archivo dañado');
      parts.push(data);
    }
  } finally {
    dec.close();
  }
  return new Blob(parts as BlobPart[], {
    type: VIEWABLE.test(mime) ? mime : 'application/octet-stream',
  });
}

/**
 * Una copia por enviar: lo que hace falta para abrirla y mandarla. Va en la bandeja de salida, que
 * se guarda cifrada. En la base solo queda el archivo ya cifrado, y es el mismo que se sube.
 */
interface Waiting {
  id: string;
  key: string;
  size: number;
  mime: string;
}
const parse = (uri: string) => JSON.parse(uri) as Waiting;

/** Guarda un archivo bajado, si queda sitio: sin él se vuelve a bajar. */
async function remember(id: string, sealed: Blob): Promise<void> {
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  if (usage + sealed.size < quota * MAX_USAGE) await chatFiles().putFile(id, sealed);
}

/** Baja un adjunto, lo descifra y devuelve su dirección local; si ya estaba, solo la dirección. */
async function fetchPlain(pointer: AttachmentPointer, once?: boolean): Promise<string> {
  const ready = urls.get(pointer.id);
  if (ready) return ready;
  await initCrypto();
  const saved = await chatFiles().getFile(pointer.id);
  // El tamaño lo dice quien envía: si llega más de lo anunciado, se corta (SEC2-11).
  const limit = sealedSize(pointer.size);
  const sealed =
    saved ??
    new Blob([
      (await withSession((token) =>
        requestBytes(`${PATH}/${pointer.id}`, { token, maxBytes: limit }),
      )) as BlobPart,
    ]);
  if (sealed.size !== limit) throw new Error('Archivo dañado');
  const plain = await unseal(sealed, fromBase64(pointer.key), pointer.mime);
  // Lo de una sola vez no se guarda.
  if (!saved && !once) await remember(pointer.id, sealed).catch(() => undefined);
  return show(pointer.id, plain);
}

export const attachmentFiles: AttachmentFiles = {
  async keep(uri) {
    const plain = await (await fetch(uri)).blob();
    if (!plain.size) throw new EmptyFileError();
    await initCrypto();
    const key = generateKey();
    const id = uuidv7();
    await chatFiles().putFile(WAITING + id, await seal(plain, key));
    show(id, plain);
    const waiting: Waiting = { id, key: toBase64(key), size: plain.size, mime: plain.type };
    return JSON.stringify(waiting);
  },

  locate: (uri) => urls.get(parse(uri).id) ?? '',

  async release(uri) {
    const { id } = parse(uri);
    forget(id);
    await chatFiles().deleteFile(WAITING + id);
  },

  async adopt(uri, pointer) {
    const { id } = parse(uri);
    const sealed = await chatFiles().getFile(WAITING + id);
    if (sealed) await remember(pointer.id, sealed).catch(() => undefined);
    const url = urls.get(id);
    if (url) urls.set(pointer.id, url);
    urls.delete(id);
    await chatFiles().deleteFile(WAITING + id);
  },

  async sweep(waiting) {
    await initCrypto();
    const wanted = new Map(waiting.map(parse).map((item) => [WAITING + item.id, item]));
    for (const stored of await chatFiles().fileIds()) {
      if (!stored.startsWith(WAITING)) continue;
      const item = wanted.get(stored);
      if (!item) await chatFiles().deleteFile(stored);
      else if (!urls.has(item.id)) {
        const sealed = await chatFiles().getFile(stored);
        show(item.id, await unseal(sealed!, fromBase64(item.key), item.mime));
      }
    }
  },

  async upload(uri) {
    const { id, key, size } = parse(uri);
    const sealed = await chatFiles().getFile(WAITING + id);
    if (!sealed) throw new EmptyFileError();
    const answer = await withSession((token) =>
      requestBytes(PATH, { method: 'PUT', body: sealed, token }),
    );
    const uploaded = parseResponse(AttachmentUploadResponseSchema, JSON.parse(utf8Decode(answer)));
    return { id: uploaded.id, key, size };
  },

  async remove(pointer) {
    forget(pointer.id);
    await chatFiles().deleteFile(pointer.id);
  },

  opened: (pointer) => urls.get(pointer.id) ?? null,

  // Lo de una sola vez, abierto, solo está en memoria hasta que se cierra.
  download: (pointer, { once } = {}) => downloadOnce(pointer.id, () => fetchPlain(pointer, once)),
};

import sodium from 'libsodium-wrappers-sumo';
import { initCrypto } from './sodium';

/**
 * Cifrado de archivos por trozos (secretstream XChaCha20-Poly1305), para adjuntos de hasta 2 GB
 * sin cargarlos enteros en memoria (MSG-09). Formato: cabecera y trozos cifrados de tamaño fijo;
 * el último lleva la marca final, así que un archivo cortado o reordenado no se descifra.
 */
export const STREAM_CHUNK_BYTES = 64 * 1024;

const lib = () => {
  if (!sodium.crypto_secretstream_xchacha20poly1305_init_push) {
    throw new Error('Llama a initCrypto() antes de usar @lumen/crypto');
  }
  return sodium;
};

export const streamHeaderBytes = () => lib().crypto_secretstream_xchacha20poly1305_HEADERBYTES;
/** Tamaño de un trozo cifrado completo: lo que hay que leer para descifrar uno. */
export const streamCipherChunkBytes = () =>
  STREAM_CHUNK_BYTES + lib().crypto_secretstream_xchacha20poly1305_ABYTES;

export interface StreamEncryptor {
  header: Uint8Array;
  push(chunk: Uint8Array, last: boolean): Uint8Array;
}

export function streamEncryptor(key: Uint8Array): StreamEncryptor {
  const s = lib();
  const { state, header } = s.crypto_secretstream_xchacha20poly1305_init_push(key);
  return {
    header,
    push: (chunk, last) => {
      if (chunk.length > STREAM_CHUNK_BYTES) throw new RangeError('Trozo demasiado grande');
      const tag = last
        ? s.crypto_secretstream_xchacha20poly1305_TAG_FINAL
        : s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
      return s.crypto_secretstream_xchacha20poly1305_push(state, chunk, null, tag);
    },
  };
}

export interface StreamDecryptor {
  pull(chunk: Uint8Array): { data: Uint8Array; last: boolean };
}

export function streamDecryptor(key: Uint8Array, header: Uint8Array): StreamDecryptor {
  const s = lib();
  const state = s.crypto_secretstream_xchacha20poly1305_init_pull(header, key);
  let done = false;
  return {
    pull: (chunk) => {
      const out = done ? false : s.crypto_secretstream_xchacha20poly1305_pull(state, chunk, null);
      if (!out) throw new Error('No se ha podido descifrar');
      done = out.tag === s.crypto_secretstream_xchacha20poly1305_TAG_FINAL;
      return { data: out.message, last: done };
    },
  };
}

/** Cifra en memoria (archivos pequeños y pruebas). */
export async function encryptStream(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  await initCrypto();
  const enc = streamEncryptor(key);
  const parts = [enc.header];
  for (let at = 0; at === 0 || at < data.length; at += STREAM_CHUNK_BYTES) {
    parts.push(
      enc.push(data.subarray(at, at + STREAM_CHUNK_BYTES), at + STREAM_CHUNK_BYTES >= data.length),
    );
  }
  return concat(parts);
}

/** Descifra en memoria. Falla si falta el final, si sobra algo o si se ha tocado un byte. */
export async function decryptStream(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  await initCrypto();
  const headerBytes = streamHeaderBytes();
  const chunkBytes = streamCipherChunkBytes();
  const dec = streamDecryptor(key, data.subarray(0, headerBytes));
  const parts: Uint8Array[] = [];
  let last = false;
  for (let at = headerBytes; at < data.length; at += chunkBytes) {
    if (last) throw new Error('No se ha podido descifrar');
    const out = dec.pull(data.subarray(at, at + chunkBytes));
    parts.push(out.data);
    last = out.last;
  }
  if (!last) throw new Error('No se ha podido descifrar');
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

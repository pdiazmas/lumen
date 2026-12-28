import type sodiumModule from 'libsodium-wrappers-sumo';
import type { CryptoBackend } from './backend';

type Sodium = typeof sodiumModule;
let backend: CryptoBackend | null = null;
let ready: Promise<void> | null = null;

/**
 * Usa otras primitivas en vez de libsodium. La app la llama al arrancar con las del módulo nativo;
 * después, `initCrypto` ya no carga libsodium.
 */
export function setCryptoBackend(native: CryptoBackend): void {
  backend = native;
  ready = Promise.resolve();
}

/**
 * Carga e inicializa libsodium una sola vez, salvo que ya haya otras primitivas. Se carga al
 * llamarla, no al importar el paquete: en la web, donde no hay chat, no se descarga (NFR-20).
 */
export function loadSodium(): Promise<void> {
  ready ??= import('libsodium-wrappers-sumo').then(async (module) => {
    const lib = ((module as { default?: Sodium }).default ?? module) as Sodium;
    await lib.ready;
    backend = libsodiumBackend(lib);
  });
  return ready;
}

/** Primitivas ya listas; uso interno del paquete. */
export function lib(): CryptoBackend {
  if (!backend) throw new Error('Llama a initCrypto() antes de usar @lumen/crypto');
  return backend;
}

function libsodiumBackend(s: Sodium): CryptoBackend {
  type State = ReturnType<Sodium['crypto_secretstream_xchacha20poly1305_init_pull']>;
  const streams = new Map<number, State>();
  let next = 1;
  const keep = (state: State) => {
    const handle = next++;
    streams.set(handle, state);
    return handle;
  };
  const state = (handle: number) => {
    const found = streams.get(handle);
    if (!found) throw new Error('Flujo cifrado cerrado');
    return found;
  };
  return {
    randomBytes: (length) => s.randombytes_buf(length),
    aeadEncrypt: (key, nonce, message, context) =>
      s.crypto_aead_xchacha20poly1305_ietf_encrypt(message, context, null, nonce, key),
    aeadDecrypt: (key, nonce, ciphertext, context) =>
      s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertext, context, nonce, key),
    generichash: (length, message, key) => s.crypto_generichash(length, message, key),
    kdfDerive: (length, id, context, key) => s.crypto_kdf_derive_from_key(length, id, context, key),
    pwhash: (length, password, salt, ops, mem) =>
      s.crypto_pwhash(length, password, salt, ops, mem, s.crypto_pwhash_ALG_ARGON2ID13),
    pwhashStr: (password, ops, mem) => s.crypto_pwhash_str(password, ops, mem),
    pwhashStrVerify: (stored, password) => {
      try {
        return s.crypto_pwhash_str_verify(stored, password);
      } catch {
        return false;
      }
    },
    equal: (a, b) => a.length === b.length && s.memcmp(a, b),
    streamPushInit: (key) => {
      const { state: pushState, header } = s.crypto_secretstream_xchacha20poly1305_init_push(key);
      return { handle: keep(pushState), header };
    },
    streamPush: (handle, chunk, last) => {
      const tag = last
        ? s.crypto_secretstream_xchacha20poly1305_TAG_FINAL
        : s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
      const out = s.crypto_secretstream_xchacha20poly1305_push(state(handle), chunk, null, tag);
      if (last) streams.delete(handle);
      return out;
    },
    streamPullInit: (key, header) =>
      keep(s.crypto_secretstream_xchacha20poly1305_init_pull(header, key)),
    streamPull: (handle, chunk) => {
      const out = s.crypto_secretstream_xchacha20poly1305_pull(state(handle), chunk, null);
      if (!out) {
        streams.delete(handle);
        throw new Error('No se ha podido descifrar');
      }
      const last = out.tag === s.crypto_secretstream_xchacha20poly1305_TAG_FINAL;
      if (last) streams.delete(handle);
      return { data: out.message, last };
    },
    streamFree: (handle) => void streams.delete(handle),
  };
}

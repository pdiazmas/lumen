import sodium from 'libsodium-wrappers-sumo';

/**
 * Envoltorio de libsodium. Es la única puerta a la criptografía simétrica, hashes y derivación de claves
 * en LUMEN (regla de código 7 de AGENTS.md). No expone algoritmos débiles ni permite claves fijas.
 */

let ready: Promise<void> | null = null;

/** Inicializa libsodium una sola vez. Llamar antes de cualquier otra función. */
export function initCrypto(): Promise<void> {
  ready ??= sodium.ready;
  return ready;
}

function lib() {
  if (!sodium.crypto_aead_xchacha20poly1305_ietf_encrypt) {
    throw new Error('Llama a initCrypto() antes de usar @lumen/crypto');
  }
  return sodium;
}

export const KEY_BYTES = 32;

/** Bytes aleatorios de un generador criptográficamente seguro. */
export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0 || length > 1 << 20)
    throw new RangeError('Longitud no válida');
  return lib().randombytes_buf(length);
}

/** Clave nueva de 256 bits para cifrado simétrico. */
export function generateKey(): Uint8Array {
  return lib().crypto_aead_xchacha20poly1305_ietf_keygen();
}

export interface Sealed {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

/**
 * Cifrado autenticado XChaCha20-Poly1305 con nonce aleatorio de 192 bits.
 * `context` se autentica sin cifrar (por ejemplo, el id del usuario y el campo), para que un
 * cifrado no se pueda mover a otro registro (cifrado a nivel de campo, SEC-15).
 */
export function encrypt(key: Uint8Array, plaintext: Uint8Array, context = ''): Sealed {
  assertKey(key);
  const s = lib();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ciphertext = s.crypto_aead_xchacha20poly1305_ietf_encrypt(
    plaintext,
    context,
    null,
    nonce,
    key,
  );
  return { nonce, ciphertext };
}

/** Descifra y verifica. Lanza un error genérico si la clave, el contexto o los datos no cuadran. */
export function decrypt(key: Uint8Array, sealed: Sealed, context = ''): Uint8Array {
  assertKey(key);
  try {
    return lib().crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      sealed.ciphertext,
      context,
      sealed.nonce,
      key,
    );
  } catch {
    throw new Error('No se ha podido descifrar');
  }
}

/** Junta nonce y texto cifrado en un solo bloque, para guardarlo como archivo (fotos, audios). */
export function joinSealed(sealed: Sealed): Uint8Array {
  const out = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
  out.set(sealed.nonce);
  out.set(sealed.ciphertext, sealed.nonce.length);
  return out;
}

export function splitSealed(raw: Uint8Array): Sealed {
  const n = lib().crypto_aead_xchacha20poly1305_ietf_NPUBBYTES;
  if (raw.length <= n) throw new Error('Dato cifrado no válido');
  return { nonce: raw.slice(0, n), ciphertext: raw.slice(n) };
}

/** Serializa nonce y texto cifrado en un solo texto base64 para guardarlo en una columna. */
export function packSealed(sealed: Sealed): string {
  const s = lib();
  return s.to_base64(joinSealed(sealed), s.base64_variants.URLSAFE_NO_PADDING);
}

export function unpackSealed(packed: string): Sealed {
  const s = lib();
  return splitSealed(s.from_base64(packed, s.base64_variants.URLSAFE_NO_PADDING));
}

/** Hash BLAKE2b de 256 bits (con clave opcional, para seudonimizar identificadores en logs). */
export function hash(data: Uint8Array | string, key?: Uint8Array): Uint8Array {
  return lib().crypto_generichash(32, data, key ?? null);
}

/** Seudónimo estable y no reversible de un identificador (regla de código 5). */
export function pseudonymize(id: string, key: Uint8Array): string {
  assertKey(key);
  return lib().to_hex(hash(id, key)).slice(0, 32);
}

/** Deriva subclaves independientes de una clave maestra (por módulo o por campo). */
export function deriveSubkey(master: Uint8Array, id: number, context: string): Uint8Array {
  assertKey(master);
  if (context.length !== 8) throw new Error('El contexto de derivación debe tener 8 caracteres');
  return lib().crypto_kdf_derive_from_key(KEY_BYTES, id, context, master);
}

/** Deriva una clave de una contraseña o frase con Argon2id (copia cifrada, MSG-28). */
export function deriveKeyFromPassphrase(passphrase: string, salt: Uint8Array): Uint8Array {
  const s = lib();
  if (salt.length !== s.crypto_pwhash_SALTBYTES) throw new Error('Sal no válida');
  return s.crypto_pwhash(
    KEY_BYTES,
    passphrase,
    salt,
    s.crypto_pwhash_OPSLIMIT_MODERATE,
    s.crypto_pwhash_MEMLIMIT_MODERATE,
    s.crypto_pwhash_ALG_ARGON2ID13,
  );
}

export function passphraseSalt(): Uint8Array {
  return randomBytes(lib().crypto_pwhash_SALTBYTES);
}

/** Hash de contraseña con Argon2id para guardar en servidor (verificación en dos pasos, NUC-04). */
export function hashPassword(password: string): string {
  const s = lib();
  return s.crypto_pwhash_str(
    password,
    s.crypto_pwhash_OPSLIMIT_MODERATE,
    s.crypto_pwhash_MEMLIMIT_MODERATE,
  );
}

/** Comprueba una contraseña contra su hash Argon2id. Nunca lanza con hashes mal formados. */
export function verifyPassword(stored: string, password: string): boolean {
  try {
    return lib().crypto_pwhash_str_verify(stored, password);
  } catch {
    return false;
  }
}

/** Secreto aleatorio en base64url (tokens de sesión, identificadores de reto). */
export function randomToken(bytes = 32): string {
  return lib().to_base64(randomBytes(bytes), lib().base64_variants.URLSAFE_NO_PADDING);
}

/** Identificador UUID v7 (ordenable por tiempo, 74 bits aleatorios; RFC 9562). */
export function uuidv7(now = Date.now()): string {
  const b = randomBytes(16);
  let ms = now;
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = lib().to_hex(b);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Huella con clave en hexadecimal, para guardar y buscar secretos sin guardarlos en claro. */
export function keyedDigest(value: string, key: Uint8Array): string {
  assertKey(key);
  return lib().to_hex(hash(value, key));
}

/** Comparación en tiempo constante. */
export function equalConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && lib().memcmp(a, b);
}

/** Borra una clave de memoria en cuanto deja de hacer falta. */
export function wipe(buf: Uint8Array): void {
  lib().memzero(buf);
}

function assertKey(key: Uint8Array) {
  if (!(key instanceof Uint8Array) || key.length !== KEY_BYTES) throw new Error('Clave no válida');
  if (key.every((b) => b === 0)) throw new Error('Clave no válida');
}

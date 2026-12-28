import { SIZES } from './backend';
import { lib, loadSodium } from './load';

export type { CryptoBackend } from './backend';
export { setCryptoBackend } from './load';

/**
 * Única puerta a la criptografía simétrica, hashes y derivación de claves en LUMEN (regla de
 * código 7 de AGENTS.md), con las primitivas de libsodium o del núcleo nativo. No expone
 * algoritmos débiles ni permite claves fijas.
 */

/** Prepara las primitivas una sola vez. Llamar antes de cualquier otra función. */
export const initCrypto = loadSodium;

export const KEY_BYTES = 32;

/** Bytes aleatorios de un generador criptográficamente seguro. */
export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0 || length > 1 << 20)
    throw new RangeError('Longitud no válida');
  return lib().randomBytes(length);
}

/** Clave nueva de 256 bits para cifrado simétrico. */
export function generateKey(): Uint8Array {
  return randomBytes(KEY_BYTES);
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
  const nonce = randomBytes(SIZES.aeadNonce);
  return { nonce, ciphertext: lib().aeadEncrypt(key, nonce, plaintext, utf8(context)) };
}

/** Descifra y verifica. Lanza un error genérico si la clave, el contexto o los datos no cuadran. */
export function decrypt(key: Uint8Array, sealed: Sealed, context = ''): Uint8Array {
  assertKey(key);
  try {
    return lib().aeadDecrypt(key, sealed.nonce, sealed.ciphertext, utf8(context));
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
  const n = SIZES.aeadNonce;
  if (raw.length <= n) throw new Error('Dato cifrado no válido');
  return { nonce: raw.slice(0, n), ciphertext: raw.slice(n) };
}

/** Serializa nonce y texto cifrado en un solo texto base64 para guardarlo en una columna. */
export function packSealed(sealed: Sealed): string {
  return toBase64Url(joinSealed(sealed));
}

export function unpackSealed(packed: string): Sealed {
  return splitSealed(fromBase64Url(packed));
}

/** Hash BLAKE2b de 256 bits (con clave opcional, para seudonimizar identificadores en logs). */
export function hash(data: Uint8Array | string, key?: Uint8Array): Uint8Array {
  return lib().generichash(32, typeof data === 'string' ? utf8(data) : data, key ?? null);
}

/** Seudónimo estable y no reversible de un identificador (regla de código 5). */
export function pseudonymize(id: string, key: Uint8Array): string {
  assertKey(key);
  return toHex(hash(id, key)).slice(0, 32);
}

/** Deriva subclaves independientes de una clave maestra (por módulo o por campo). */
export function deriveSubkey(master: Uint8Array, id: number, context: string): Uint8Array {
  assertKey(master);
  if (context.length !== 8) throw new Error('El contexto de derivación debe tener 8 caracteres');
  return lib().kdfDerive(KEY_BYTES, id, context, master);
}

/** Deriva una clave de una contraseña o frase con Argon2id (copia cifrada, MSG-28). */
export function deriveKeyFromPassphrase(passphrase: string, salt: Uint8Array): Uint8Array {
  if (salt.length !== SIZES.pwhashSalt) throw new Error('Sal no válida');
  return lib().pwhash(KEY_BYTES, utf8(passphrase), salt, SIZES.opsModerate, SIZES.memModerate);
}

export function passphraseSalt(): Uint8Array {
  return randomBytes(SIZES.pwhashSalt);
}

/** Hash de contraseña con Argon2id donde no hay Node: el código de los chats ocultos, en el móvil. */
export function hashPassword(password: string): string {
  return lib().pwhashStr(utf8(password), SIZES.opsModerate, SIZES.memModerate);
}

/** Comprueba una contraseña contra su hash Argon2id. Nunca lanza con hashes mal formados. */
export function verifyPassword(stored: string, password: string): boolean {
  return lib().pwhashStrVerify(stored, utf8(password));
}

/** Secreto aleatorio en base64url (tokens de sesión, identificadores de reto). */
export function randomToken(bytes = 32): string {
  return toBase64Url(randomBytes(bytes));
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
  const hex = toHex(b);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Huella con clave en hexadecimal, para guardar y buscar secretos sin guardarlos en claro. */
export function keyedDigest(value: string, key: Uint8Array): string {
  assertKey(key);
  return toHex(hash(value, key));
}

/** Comparación en tiempo constante. */
export function equalConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && lib().equal(a, b);
}

function assertKey(key: Uint8Array) {
  if (!(key instanceof Uint8Array) || key.length !== KEY_BYTES) throw new Error('Clave no válida');
  if (key.every((b) => b === 0)) throw new Error('Clave no válida');
}

const encoder = new TextEncoder();
const utf8 = (text: string) => encoder.encode(text);

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const URL_CODES = Uint8Array.from(URL_ALPHABET, (letter) => letter.charCodeAt(0));
/** Bytes que se pasan a texto de una vez; múltiplo de 3 para no partir ninguna letra. */
const CHUNK_BYTES = 6 * 1024;
/** Valor de cada letra por su código: buscarla en el alfabeto tardaba segundos con una foto (PERF-12). */
const URL_VALUES = new Uint8Array(128);
for (let i = 0; i < URL_ALPHABET.length; i++) URL_VALUES[URL_ALPHABET.charCodeAt(i)] = i;

/**
 * base64url sin relleno, como `URLSAFE_NO_PADDING` de libsodium. Por trozos: letra a letra, la copia de
 * un historial grande paraba la app varios segundos y llenaba la memoria (R5A-02).
 */
function toBase64Url(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += CHUNK_BYTES) {
    const chunk = bytes.subarray(start, start + CHUNK_BYTES);
    const codes = new Uint8Array(Math.ceil((chunk.length * 8) / 6));
    let at = 0;
    for (let i = 0; i < chunk.length; i += 3) {
      const n = (chunk[i]! << 16) | ((chunk[i + 1] ?? 0) << 8) | (chunk[i + 2] ?? 0);
      // Lo que se pasa del final, si el último grupo no está completo, no cabe y se ignora.
      for (let shift = 18; shift >= 0; shift -= 6) codes[at++] = URL_CODES[(n >> shift) & 63]!;
    }
    parts.push(String.fromCharCode(...codes));
  }
  return parts.join('');
}

function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1)
    throw new Error('Dato cifrado no válido');
  const out = new Uint8Array(Math.floor((text.length * 6) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    value = (value << 6) | URL_VALUES[text.charCodeAt(i)]!;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

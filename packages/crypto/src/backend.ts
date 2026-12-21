/**
 * Primitivas que hay debajo de `@lumen/crypto`. En Node y en la web las da libsodium (con
 * WebAssembly); en el móvil, el núcleo en Rust del módulo nativo `lumen-crypto`, porque Hermes no
 * tiene WebAssembly. Las dos dan los mismos resultados: el núcleo pasa los vectores de libsodium.
 */
export interface CryptoBackend {
  randomBytes(length: number): Uint8Array;
  /** XChaCha20-Poly1305 IETF; `context` se autentica sin cifrar. */
  aeadEncrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    message: Uint8Array,
    context: Uint8Array,
  ): Uint8Array;
  /** Lanza si la clave, el nonce, el contexto o el texto cifrado no cuadran. */
  aeadDecrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
    context: Uint8Array,
  ): Uint8Array;
  /** BLAKE2b con clave opcional. */
  generichash(length: number, message: Uint8Array, key: Uint8Array | null): Uint8Array;
  kdfDerive(length: number, subkeyId: number, context: string, key: Uint8Array): Uint8Array;
  /** Argon2id 1.3. */
  pwhash(
    length: number,
    password: Uint8Array,
    salt: Uint8Array,
    opslimit: number,
    memlimit: number,
  ): Uint8Array;
  pwhashStr(password: Uint8Array, opslimit: number, memlimit: number): string;
  /** Nunca lanza: un hash mal formado es una contraseña que no coincide. */
  pwhashStrVerify(stored: string, password: Uint8Array): boolean;
  /** Comparación en tiempo constante (longitudes iguales). */
  equal(a: Uint8Array, b: Uint8Array): boolean;
  /** Secretstream XChaCha20-Poly1305. El estado se identifica con un número y se libera al
   * acabar el flujo o con `streamFree`. */
  streamPushInit(key: Uint8Array): { handle: number; header: Uint8Array };
  streamPush(handle: number, chunk: Uint8Array, last: boolean): Uint8Array;
  streamPullInit(key: Uint8Array, header: Uint8Array): number;
  /** Lanza si el trozo no se puede descifrar. */
  streamPull(handle: number, chunk: Uint8Array): { data: Uint8Array; last: boolean };
  streamFree(handle: number): void;
}

/** Tamaños y parámetros fijos de libsodium que usa el paquete. */
export const SIZES = {
  aeadNonce: 24,
  pwhashSalt: 16,
  streamHeader: 24,
  streamOverhead: 17,
  /** crypto_pwhash_OPSLIMIT_MODERATE y MEMLIMIT_MODERATE. */
  opsModerate: 3,
  memModerate: 268_435_456,
} as const;

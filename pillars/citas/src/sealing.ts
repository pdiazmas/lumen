import {
  decrypt,
  deriveSubkey,
  encrypt,
  joinSealed,
  packSealed,
  splitSealed,
  unpackSealed,
} from '@lumen/crypto';

/** Claves del pilar, derivadas de su clave maestra (gestor de secretos, SEC-16). */
export interface CitasKeys {
  /** Campos sensibles de la base: orientación, intención y preferencias (SEC-15). */
  field: Uint8Array;
  /** Fotos y notas de voz guardadas en el almacenamiento de objetos. */
  media: Uint8Array;
}

export function deriveCitasKeys(master: Uint8Array): CitasKeys {
  return { field: deriveSubkey(master, 1, 'citasfld'), media: deriveSubkey(master, 2, 'citasmed') };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Se rellena con espacios, que JSON ignora: el largo del cifrado no delata qué valor es. */
const PADDING = 128;
const padded = (json: string) => json.padEnd(Math.ceil(json.length / PADDING) * PADDING);

/**
 * Cifra un valor ligándolo a su propósito y a su fila (`purpose` incluye el id), para que no se
 * pueda copiar a otra persona ni a otra columna.
 */
export function sealJson<T>(key: Uint8Array, purpose: string, value: T): string {
  return packSealed(encrypt(key, encoder.encode(padded(JSON.stringify(value))), purpose));
}

export function unsealJson<T>(key: Uint8Array, purpose: string, packed: string): T {
  return JSON.parse(decoder.decode(decrypt(key, unpackSealed(packed), purpose))) as T;
}

export const sealBytes = (key: Uint8Array, purpose: string, data: Uint8Array): Uint8Array =>
  joinSealed(encrypt(key, data, purpose));

export const openBytes = (key: Uint8Array, purpose: string, raw: Uint8Array): Uint8Array =>
  decrypt(key, splitSealed(raw), purpose);

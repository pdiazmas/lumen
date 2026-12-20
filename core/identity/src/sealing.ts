import { decrypt, encrypt, keyedDigest, packSealed, unpackSealed } from '@lumen/crypto';
import type { IdentityKeys } from './context';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Cifra un campo ligándolo a su propósito, para que no se pueda mover a otra columna. */
export function seal(keys: IdentityKeys, purpose: string, value: string): string {
  return packSealed(encrypt(keys.field, encoder.encode(value), purpose));
}

export function unseal(keys: IdentityKeys, purpose: string, packed: string): string {
  return decoder.decode(decrypt(keys.field, unpackSealed(packed), purpose));
}

export function digestOf(keys: IdentityKeys, purpose: string, value: string): string {
  return keyedDigest(`${purpose}:${value}`, keys.digest);
}

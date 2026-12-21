import { getRandomValues } from 'expo-crypto';

/**
 * Hermes (el motor de JavaScript de la app) no trae `crypto.getRandomValues`, y libsodium lo
 * necesita para generar claves y nonces. Se toma del generador seguro del sistema (SecRandom en
 * iOS, SecureRandom en Android) a través de expo-crypto. En la web y en Node ya existe.
 */
if (typeof globalThis.crypto?.getRandomValues !== 'function') {
  Object.defineProperty(globalThis, 'crypto', {
    value: { ...globalThis.crypto, getRandomValues },
    configurable: true,
  });
}

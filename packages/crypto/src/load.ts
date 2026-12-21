import type sodiumModule from 'libsodium-wrappers-sumo';

type Sodium = typeof sodiumModule;
let sodium: Sodium | null = null;
let ready: Promise<void> | null = null;

/**
 * Carga e inicializa libsodium una sola vez. Se carga al llamarla, no al importar el paquete: en
 * la web, donde no hay chat, no se descarga (NFR-20).
 */
export function loadSodium(): Promise<void> {
  ready ??= import('libsodium-wrappers-sumo').then(async (module) => {
    const lib = ((module as { default?: Sodium }).default ?? module) as Sodium;
    await lib.ready;
    sodium = lib;
  });
  return ready;
}

/** libsodium ya inicializada; uso interno del paquete. */
export function lib(): Sodium {
  if (!sodium) throw new Error('Llama a initCrypto() antes de usar @lumen/crypto');
  return sodium;
}

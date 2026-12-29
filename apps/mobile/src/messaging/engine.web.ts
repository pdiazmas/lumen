import { initCrypto } from '@lumen/crypto';
import type { OlmEngine } from '@lumen/crypto/engine';

/**
 * El mismo núcleo que el móvil, en WebAssembly (D-288). Null si el navegador no lo tiene o no deja
 * guardar nada: sin sitio donde guardar las claves no puede haber chat cifrado.
 */
export async function cryptoEngine(): Promise<OlmEngine | null> {
  if (typeof WebAssembly === 'undefined' || typeof indexedDB === 'undefined') return null;
  const { createWebOlmEngine } = await import('@lumen/crypto/web');
  const [engine] = await Promise.all([createWebOlmEngine(), initCrypto()]);
  return engine;
}

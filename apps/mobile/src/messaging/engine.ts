import { setCryptoBackend } from '@lumen/crypto';
import type { OlmEngine } from '@lumen/crypto/engine';
import { nativeCryptoCore } from '../../modules/lumen-crypto';

/**
 * El motor del cifrado de los chats, o null si este dispositivo no puede tenerlo. Hermes no tiene
 * WebAssembly: en el móvil todo el cifrado va por el núcleo nativo.
 */
export async function cryptoEngine(): Promise<OlmEngine | null> {
  const core = nativeCryptoCore();
  if (!core) return null;
  setCryptoBackend(core.backend);
  return core.engine;
}

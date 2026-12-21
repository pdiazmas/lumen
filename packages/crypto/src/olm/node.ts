/**
 * El motor de mensajería con el núcleo en WebAssembly, para Node: pruebas y herramientas.
 * La app usa el núcleo nativo (módulo `lumen-crypto`) con el mismo `OlmEngine`.
 */
import { OlmEngine, type OlmCall } from './engine';

export * from './engine';

let core: OlmCall | null = null;

/** Núcleo en WebAssembly, cargado una sola vez (lo genera `pnpm build` desde `rust/`). */
export function wasmOlmCall(): OlmCall {
  core ??= (require('../../wasm/node/lumen_crypto.js') as { olmCall: OlmCall }).olmCall;
  return core;
}

export function createNodeOlmEngine(): OlmEngine {
  return new OlmEngine(wasmOlmCall());
}

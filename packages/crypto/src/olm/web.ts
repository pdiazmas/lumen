/**
 * El motor de mensajería con el núcleo en WebAssembly, para el navegador: el mismo núcleo en Rust y
 * el mismo `OlmEngine` que en el móvil. Metro publica el `.wasm` aparte y aquí llega su dirección.
 */
import { OlmEngine, type OlmCall } from './engine';

interface Glue {
  default: (options: { module_or_path: string }) => Promise<unknown>;
  olmCall: OlmCall;
}

let core: Promise<OlmCall> | null = null;

async function load(): Promise<OlmCall> {
  const glue = require('../../wasm/web/lumen_crypto.js') as Glue;
  const url = require('../../wasm/web/lumen_crypto_bg.wasm') as string;
  await glue.default({ module_or_path: url });
  return glue.olmCall;
}

/** Se descarga una sola vez; si falla la red, el siguiente intento lo vuelve a pedir. */
export async function createWebOlmEngine(): Promise<OlmEngine> {
  core ??= load().catch((error: unknown) => {
    core = null;
    throw error;
  });
  return new OlmEngine(await core);
}

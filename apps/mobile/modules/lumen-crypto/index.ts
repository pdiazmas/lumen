import type { CryptoBackend } from '@lumen/crypto';
import { OlmEngine } from '@lumen/crypto/engine';
import { fromBase64, toBase64 } from '@lumen/messaging/client';
import { requireOptionalNativeModule } from 'expo-modules-core';

/** Lo que exporta el módulo nativo (LumenCryptoModule.swift y .kt). Los bytes van en base64. */
interface NativeCrypto {
  olmCall(method: string, input: string): Promise<string>;
  randomBytes(length: number): string;
  aeadEncrypt(key: string, nonce: string, message: string, context: string): string;
  aeadDecrypt(key: string, nonce: string, ciphertext: string, context: string): string;
  generichash(length: number, message: string, key: string | null): string;
  kdfDerive(length: number, subkeyId: number, context: string, key: string): string;
  pwhash(
    length: number,
    password: string,
    salt: string,
    opslimit: number,
    memlimit: number,
  ): string;
  pwhashStr(password: string, opslimit: number, memlimit: number): string;
  pwhashStrVerify(stored: string, password: string): boolean;
  equal(a: string, b: string): boolean;
  streamPushInit(key: string): { handle: number; header: string };
  streamPush(handle: number, chunk: string, last: boolean): string;
  streamPullInit(key: string, header: string): number;
  streamPull(handle: number, chunk: string): { data: string; last: boolean };
  streamFree(handle: number): void;
}

const CODES = /\b(BAD_INPUT|INVALID_SIGNATURE|DUPLICATE_MESSAGE|INVALID_MESSAGE|UNKNOWN_METHOD)\b/;

/** El código del núcleo viaja en el mensaje del error nativo; el motor lo espera como mensaje. */
function coreError(error: unknown): Error {
  const message = error instanceof Error ? error.message : '';
  return new Error(CODES.exec(message)?.[1] ?? 'INVALID_MESSAGE');
}

const b64 = toBase64;
const bytes = fromBase64;

function backend(native: NativeCrypto): CryptoBackend {
  const call = <T>(run: () => T): T => {
    try {
      return run();
    } catch (error) {
      throw coreError(error);
    }
  };
  return {
    randomBytes: (length) => bytes(call(() => native.randomBytes(length))),
    aeadEncrypt: (key, nonce, message, context) =>
      bytes(call(() => native.aeadEncrypt(b64(key), b64(nonce), b64(message), b64(context)))),
    aeadDecrypt: (key, nonce, ciphertext, context) =>
      bytes(call(() => native.aeadDecrypt(b64(key), b64(nonce), b64(ciphertext), b64(context)))),
    generichash: (length, message, key) =>
      bytes(call(() => native.generichash(length, b64(message), key ? b64(key) : null))),
    kdfDerive: (length, id, context, key) =>
      bytes(call(() => native.kdfDerive(length, id, context, b64(key)))),
    pwhash: (length, password, salt, ops, mem) =>
      bytes(call(() => native.pwhash(length, b64(password), b64(salt), ops, mem))),
    pwhashStr: (password, ops, mem) => call(() => native.pwhashStr(b64(password), ops, mem)),
    pwhashStrVerify: (stored, password) => native.pwhashStrVerify(stored, b64(password)),
    equal: (a, b) => native.equal(b64(a), b64(b)),
    streamPushInit: (key) => {
      const start = call(() => native.streamPushInit(b64(key)));
      return { handle: start.handle, header: bytes(start.header) };
    },
    streamPush: (handle, chunk, last) =>
      bytes(call(() => native.streamPush(handle, b64(chunk), last))),
    streamPullInit: (key, header) => call(() => native.streamPullInit(b64(key), b64(header))),
    streamPull: (handle, chunk) => {
      const out = call(() => native.streamPull(handle, b64(chunk)));
      return { data: bytes(out.data), last: out.last };
    },
    streamFree: (handle) => native.streamFree(handle),
  };
}

export interface NativeCryptoCore {
  /** Primitivas para `setCryptoBackend` de @lumen/crypto. */
  backend: CryptoBackend;
  /** Motor de mensajería cifrada sobre el mismo núcleo. */
  engine: OlmEngine;
}

/**
 * El núcleo en Rust de @lumen/crypto compilado para el móvil. Null donde no hay módulo nativo
 * (navegador, Expo Go): el navegador usa el mismo núcleo
 * en WebAssembly (`messaging/engine.web.ts`, D-288).
 */
export function nativeCryptoCore(): NativeCryptoCore | null {
  const native = requireOptionalNativeModule<NativeCrypto>('LumenCrypto');
  if (!native) return null;
  const olmCall = (method: string, input: string) =>
    native.olmCall(method, input).catch((error: unknown) => {
      throw coreError(error);
    });
  return { backend: backend(native), engine: new OlmEngine(olmCall) };
}

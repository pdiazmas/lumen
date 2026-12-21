import { SignalError, type SignalEngine, type SignalErrorCode } from '@lumen/crypto/engine';
import { requireOptionalNativeModule } from 'expo-modules-core';

const METHODS = [
  'createIdentity',
  'open',
  'generatePreKeys',
  'generateSignedPreKey',
  'generateKyberPreKeys',
  'hasSession',
  'processBundle',
  'encrypt',
  'decrypt',
  'trustIdentity',
  'safetyNumber',
  'matchesScanned',
] as const satisfies readonly (keyof SignalEngine)[];

const CODES: readonly SignalErrorCode[] = [
  'UNTRUSTED_IDENTITY',
  'DUPLICATE_MESSAGE',
  'INVALID_MESSAGE',
];

type NativeSignal = Record<(typeof METHODS)[number], (...args: unknown[]) => Promise<unknown>>;

/** Los errores del módulo nativo llegan con su código; la app los distingue como `SignalError`. */
function toSignalError(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (CODES.includes(code as SignalErrorCode)) throw new SignalError(code as SignalErrorCode);
  throw error;
}

/**
 * Motor Signal nativo (libsignal oficial en Swift y Kotlin). Null donde no hay módulo nativo:
 * en el navegador y en Expo Go. Ahí la app no ofrece chat cifrado (D-29).
 */
export function nativeSignalEngine(): SignalEngine | null {
  const native = requireOptionalNativeModule<NativeSignal>('LumenSignal');
  if (!native) return null;
  const engine = Object.fromEntries(
    METHODS.map((name) => [
      name,
      (...args: unknown[]) => native[name](...args).catch(toSignalError),
    ]),
  );
  return engine as unknown as SignalEngine;
}

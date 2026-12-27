import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { Platform } from 'react-native';
import { ActionError } from './actionError';

/**
 * Passkeys en el dispositivo. En el navegador usan WebAuthn. En iOS y Android necesitan un dominio
 * asociado firmado con una cuenta de desarrollador de pago, así que de momento no se ofrecen allí
 * (ver docs/DECISIONES.md, D-21).
 */
export const passkeysSupported = () => Platform.OS === 'web' && browserSupportsWebAuthn();

/** Por qué no ha seguido el navegador: cancelar no es un fallo, y repetir no crea la que ya está. */
const EXPLAINED: Record<string, string> = {
  NotAllowedError: 'auth.passkeyCancelled',
  AbortError: 'auth.passkeyCancelled',
  InvalidStateError: 'auth.passkeyAlready',
};

const explain = (error: unknown): never => {
  const key = error instanceof Error && EXPLAINED[error.name];
  throw key ? new ActionError(key) : error;
};

type Options = Record<string, unknown>;

export function createPasskey(options: Options) {
  return startRegistration({
    optionsJSON: options as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'],
  }).catch(explain);
}

export function signWithPasskey(options: Options) {
  return startAuthentication({
    optionsJSON: options as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
  }).catch(explain);
}

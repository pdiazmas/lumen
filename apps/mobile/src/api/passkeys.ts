import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { Platform } from 'react-native';

/**
 * Passkeys en el dispositivo. En el navegador usan WebAuthn. En iOS y Android necesitan un dominio
 * asociado firmado con una cuenta de desarrollador de pago, así que de momento no se ofrecen allí
 * (ver docs/DECISIONES.md, D-21).
 */
export const passkeysSupported = () => Platform.OS === 'web' && browserSupportsWebAuthn();

type Options = Record<string, unknown>;

export function createPasskey(options: Options) {
  return startRegistration({
    optionsJSON: options as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'],
  });
}

export function signWithPasskey(options: Options) {
  return startAuthentication({
    optionsJSON: options as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
  });
}

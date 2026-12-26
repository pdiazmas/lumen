import type { StaffLoginFinish, WebAuthnChallenge } from '@lumen/contracts';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { ApiError, api } from './api';
import type { ActionResult } from './useAction';

type TouchOptions = Parameters<typeof startAuthentication>[0]['optionsJSON'];
type RegisterOptions = Parameters<typeof startRegistration>[0]['optionsJSON'];

const NO_KEY =
  'No se ha usado ninguna llave. Conéctala, vuelve a intentarlo y tócala cuando parpadee.';

/** Es lo primero que se pide al entrar: suele encontrar dormido al servidor (RED10-04). */
const askChallenge = (path: string, body?: unknown) =>
  api<WebAuthnChallenge>('POST', path, body, true);

/** Pide tocar una llave ya registrada y devuelve lo que la comprueba en el servidor. */
export async function touchKey(): Promise<StaffLoginFinish> {
  const { challengeId, options } = await askChallenge('session/options');
  const response = await startAuthentication({
    optionsJSON: options as unknown as TouchOptions,
  }).catch(() => {
    throw new ApiError('NETWORK', NO_KEY);
  });
  return { challengeId, response: { ...response } };
}

/** Registra una llave nueva con el código de una invitación. */
export async function registerKey(invite: string): Promise<void> {
  const { challengeId, options } = await askChallenge('enroll/options', { invite });
  const response = await startRegistration({ optionsJSON: options as unknown as RegisterOptions });
  await api('POST', 'enroll', { invite, challengeId, response });
}

/** El navegador falla así cuando se cancela, se acaba el tiempo o la llave ya está registrada. */
export const keyFailure = (error: unknown): ActionResult => ({
  tone: 'danger',
  text: error instanceof ApiError ? error.message : NO_KEY,
});

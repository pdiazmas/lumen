import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type VerifiedRegistrationResponse,
  type WebAuthnCredential,
} from '@simplewebauthn/server';

/** Dominio y orígenes que aceptan las llaves (passkeys de la app o llaves físicas del panel). */
export interface RelyingParty {
  rpId: string;
  origins: string[];
}

export type RegistrationInfo = NonNullable<VerifiedRegistrationResponse['registrationInfo']>;
export type StoredCredential = Omit<WebAuthnCredential, 'transports'> & { transports: string[] };

/** Alta de una credencial, siempre con verificación del usuario. `null` si no es válida. */
export async function verifyRegistration(
  rp: RelyingParty,
  challenge: string,
  response: unknown,
): Promise<RegistrationInfo | null> {
  const result = await verifyRegistrationResponse({
    response: response as RegistrationResponseJSON,
    expectedChallenge: challenge,
    expectedOrigin: rp.origins,
    expectedRPID: rp.rpId,
    requireUserVerification: true,
  }).catch(() => null);
  return result?.verified && result.registrationInfo ? result.registrationInfo : null;
}

/** Id de la credencial con la que firma una respuesta de inicio de sesión. */
export const assertionCredentialId = (response: unknown): string =>
  String((response as AuthenticationResponseJSON | undefined)?.id);

/** Comprueba una firma de inicio de sesión. Devuelve el contador nuevo o `null` si no es válida. */
export async function verifyAssertion(
  rp: RelyingParty,
  challenge: string,
  response: unknown,
  credential: StoredCredential,
): Promise<number | null> {
  const result = await verifyAuthenticationResponse({
    response: response as AuthenticationResponseJSON,
    expectedChallenge: challenge,
    expectedOrigin: rp.origins,
    expectedRPID: rp.rpId,
    credential: credential as WebAuthnCredential,
    requireUserVerification: true,
  }).catch(() => null);
  return result?.verified ? result.authenticationInfo.newCounter : null;
}

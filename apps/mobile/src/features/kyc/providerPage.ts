import type { VerificationState } from '@lumen/contracts';
import { openAuthSessionAsync } from 'expo-web-browser';
import { accountApi } from '@/api/identity';

/** El proveedor tarda unos segundos en decidir después de la última foto. */
const TRIES = 5;
const WAIT_MS = 2000;

const decided = (state: VerificationState) => state !== 'none' && state !== 'pending';

/**
 * Hace la verificación en la página del proveedor, dentro de la app, y pregunta cómo ha ido
 * (NUC-05). El documento y la cara se enseñan allí: por LUMEN no pasan.
 */
export async function verifyAtProvider(url: string, sessionId: string): Promise<VerificationState> {
  await openAuthSessionAsync(url, 'lumen://verificacion');
  for (let tries = 1; ; tries++) {
    const { verification } = await accountApi.completeVerification(sessionId);
    if (decided(verification) || tries === TRIES) return verification;
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}

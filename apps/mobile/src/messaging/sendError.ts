import type { E2eError } from '@lumen/crypto/engine';
import { EditExpiredError } from './runtime';

/**
 * Texto de un envío fallido: si la otra persona no ha abierto LUMEN en ningún móvil no hay a quién
 * cifrarle, y se dice así en vez de invitar a reintentar algo que no va a salir.
 */
const KEYS: Partial<Record<E2eError['code'], string>> = {
  NO_DEVICES: 'messages.unreachable',
  UNTRUSTED_IDENTITY: 'messages.identityBlocksSend',
};

export function sendErrorKey(error: unknown): string {
  if (error instanceof EditExpiredError) return 'messages.editExpired';
  const { code } = (error ?? {}) as Partial<E2eError>;
  return (code && KEYS[code]) || 'messages.sendFailed';
}

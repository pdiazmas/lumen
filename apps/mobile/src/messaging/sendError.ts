import { E2eError } from '@lumen/crypto/engine';

/**
 * Texto de un envío fallido: si la otra persona no ha abierto LUMEN en ningún móvil no hay a quién
 * cifrarle, y se dice así en vez de invitar a reintentar algo que no va a salir.
 */
export const sendErrorKey = (error: unknown) =>
  error instanceof E2eError && error.code === 'NO_DEVICES'
    ? 'messages.unreachable'
    : 'messages.sendFailed';

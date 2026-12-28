import type { E2eError } from '@lumen/crypto/engine';

/** La edición ha llegado tarde: el mensaje ya no se puede cambiar para nadie (MSG-10). */
export class EditExpiredError extends Error {
  constructor() {
    super('Fuera del plazo de edición');
  }
}

/** Ha salido, pero este móvil no ha podido guardarlo: se repite con el mismo id (OFF2-04). */
export class NotSavedError extends Error {
  readonly code = 'NOT_SAVED';
}

/** El archivo elegido no tiene nada dentro, o ya no está (ADJ2-17). */
export class EmptyFileError extends Error {
  readonly code = 'EMPTY_FILE';
}

/** Ni el servidor ni este móvil guardan ya el archivo que se quiere reenviar (ADJ2-13). */
export class FileExpiredError extends Error {
  readonly code = 'FILE_EXPIRED';
}

/** No ha salido ni saldrá solo: se queda en su chat como «No enviado», con el motivo. */
export class NotSentError extends Error {
  readonly code: unknown;
  constructor(cause: unknown) {
    super('No enviado', { cause });
    this.code = (cause as { code?: unknown } | null)?.code;
  }
}

/** Se arreglan esperando: la conexión, el ritmo, la sesión o un móvil nuevo del contacto. */
const PASSING = new Set<unknown>([
  'NETWORK',
  'RATE_LIMITED',
  'UNAUTHENTICATED',
  'DEVICES_CHANGED',
  'NOT_SAVED',
]);

/** Mandarlo más tarde puede salir bien. */
export function isTransient(error: unknown): boolean {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  return PASSING.has(code) || (typeof status === 'number' && (status === 429 || status >= 500));
}

/**
 * La identidad del contacto ha cambiado y falta aceptarla. Se mira el código y no la clase: el error
 * puede venir de otra copia del módulo.
 */
export const isUntrusted = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 'UNTRUSTED_IDENTITY';

type Reason = E2eError['code'] | 'PAYLOAD_TOO_LARGE' | 'EMPTY_FILE' | 'FILE_EXPIRED';

/**
 * Texto de un envío fallido: si la otra persona no ha abierto LUMEN en ningún móvil no hay a quién
 * cifrarle, y se dice así en vez de invitar a reintentar algo que no va a salir.
 */
const KEYS: Partial<Record<Reason, string>> = {
  NO_DEVICES: 'messages.unreachable',
  UNTRUSTED_IDENTITY: 'messages.identityBlocksSend',
  PAYLOAD_TOO_LARGE: 'messages.fileRefused',
  EMPTY_FILE: 'messages.fileEmpty',
  FILE_EXPIRED: 'messages.forwardExpired',
};

export function sendErrorKey(error: unknown): string {
  if (error instanceof EditExpiredError) return 'messages.editExpired';
  const code = (error as { code?: Reason } | null)?.code;
  return (code && KEYS[code]) || 'messages.sendFailed';
}

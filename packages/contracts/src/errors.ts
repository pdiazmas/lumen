import { z } from 'zod';

/** Códigos de error comunes. El cliente solo ve el código y un mensaje genérico (regla de código 10). */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'PILLAR_DISABLED',
  'INVALID_CREDENTIALS',
  'CHALLENGE_EXPIRED',
  'ACCOUNT_NOT_FOUND',
  'DELIVERY_FAILED',
  'USERNAME_TAKEN',
  'ACCOUNT_FROZEN',
  'DEVICES_CHANGED',
  'INSUFFICIENT_FUNDS',
  'CARD_DECLINED',
  'PAYMENTS_HELD',
  'SPENDING_LIMIT',
  'TRANSFER_WAIT',
  'BALANCE_REMAINING',
  'ORDERS_OPEN',
  'PASSKEY_REQUIRED',
  'CONFIRMATION_REQUIRED',
  'RESERVATIONS_LIMIT',
  'SLOT_FULL',
  'PROFILE_REQUIRED',
  'JOB_CLOSED',
  'LIMIT_REACHED',
  'CONTENT_REJECTED',
  'PAYMENT_PENDING',
  'PAYEE_UNAVAILABLE',
  'SHIFTS_UNPAID',
  'INTERNAL',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorResponseSchema = z
  .object({
    error: z
      .object({
        code: ErrorCodeSchema,
        message: z.string(),
        requestId: z.string().optional(),
        fields: z.array(z.object({ path: z.string(), message: z.string() }).strict()).optional(),
      })
      .strict(),
  })
  .strict();
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const ERROR_STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  PILLAR_DISABLED: 404,
  INVALID_CREDENTIALS: 401,
  CHALLENGE_EXPIRED: 410,
  ACCOUNT_NOT_FOUND: 404,
  DELIVERY_FAILED: 503,
  USERNAME_TAKEN: 409,
  ACCOUNT_FROZEN: 423,
  DEVICES_CHANGED: 409,
  INSUFFICIENT_FUNDS: 402,
  CARD_DECLINED: 402,
  PAYMENTS_HELD: 423,
  SPENDING_LIMIT: 409,
  TRANSFER_WAIT: 409,
  BALANCE_REMAINING: 409,
  ORDERS_OPEN: 409,
  PASSKEY_REQUIRED: 403,
  CONFIRMATION_REQUIRED: 403,
  RESERVATIONS_LIMIT: 409,
  SLOT_FULL: 409,
  PROFILE_REQUIRED: 409,
  JOB_CLOSED: 409,
  LIMIT_REACHED: 409,
  CONTENT_REJECTED: 422,
  PAYMENT_PENDING: 409,
  PAYEE_UNAVAILABLE: 409,
  SHIFTS_UNPAID: 409,
  INTERNAL: 500,
};

/** Mensajes genéricos: nunca incluyen detalles internos. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  BAD_REQUEST: 'Petición no válida.',
  VALIDATION_FAILED: 'Hay datos que no son válidos.',
  UNAUTHENTICATED: 'Inicia sesión para continuar.',
  FORBIDDEN: 'No tienes permiso para hacer esto.',
  NOT_FOUND: 'No encontrado.',
  CONFLICT: 'La operación entra en conflicto con el estado actual.',
  PAYLOAD_TOO_LARGE: 'La petición es demasiado grande.',
  RATE_LIMITED: 'Demasiadas peticiones. Espera un momento.',
  PILLAR_DISABLED: 'No encontrado.',
  INVALID_CREDENTIALS: 'El código o la contraseña no son correctos.',
  CHALLENGE_EXPIRED: 'Ha caducado. Pide uno nuevo.',
  ACCOUNT_NOT_FOUND: 'Este contacto aún no tiene cuenta.',
  DELIVERY_FAILED: 'No hemos podido enviar el código.',
  USERNAME_TAKEN: 'Ese nombre de usuario no está disponible.',
  ACCOUNT_FROZEN: 'La cuenta está congelada.',
  DEVICES_CHANGED: 'Los dispositivos del destinatario han cambiado.',
  INSUFFICIENT_FUNDS: 'No hay saldo suficiente.',
  CARD_DECLINED: 'La tarjeta ha rechazado el pago.',
  PAYMENTS_HELD: 'Hemos parado tus envíos por seguridad.',
  SPENDING_LIMIT: 'Has llegado al tope de envíos de hoy o de este mes.',
  TRANSFER_WAIT:
    'Las transferencias a otros bancos se activan unos días después de abrir la cuenta.',
  BALANCE_REMAINING: 'Deja a cero tu cuenta de Banco y tus huchas antes de borrar la cuenta.',
  ORDERS_OPEN: 'Tienes pedidos de la Tienda con dinero pendiente.',
  PASSKEY_REQUIRED: 'Para gestionar una empresa hace falta una passkey.',
  CONFIRMATION_REQUIRED: 'Confirma que eres tú para seguir.',
  RESERVATIONS_LIMIT: 'Ya tienes el máximo de reservas activas.',
  SLOT_FULL: 'No queda sitio a esa hora.',
  PROFILE_REQUIRED: 'Hace falta el perfil profesional.',
  JOB_CLOSED: 'Esta oferta ya no admite candidaturas.',
  LIMIT_REACHED: 'Has llegado al máximo permitido.',
  CONTENT_REJECTED: 'El texto pide algo que no se puede pedir en LUMEN.',
  PAYMENT_PENDING: 'Otra persona del equipo ya está haciendo este pago.',
  PAYEE_UNAVAILABLE: 'La otra persona no puede recibir el pago en su cuenta LUMEN.',
  SHIFTS_UNPAID: 'Tu empresa tiene turnos firmados sin pagar.',
  INTERNAL: 'Algo ha ido mal. Inténtalo de nuevo.',
};

export class LumenError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message?: string,
    public readonly fields?: { path: string; message: string }[],
  ) {
    super(message ?? ERROR_MESSAGES[code]);
    this.name = 'LumenError';
  }
  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

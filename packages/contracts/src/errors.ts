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
  'ACCOUNT_CLOSED',
  /** Tiene apagado el modo en el que quiere publicar (NUC-09). */
  'MODE_DISABLED',
  'DEVICES_CHANGED',
  'INSUFFICIENT_FUNDS',
  'CARD_DECLINED',
  'PAYMENTS_HELD',
  'SPENDING_LIMIT',
  'TRANSFER_WAIT',
  /** Se cerró por estafa: soporte tiene que aprobar que saque el dinero. */
  'FUNDS_HELD',
  /** Con una medida, no saca lo que debe a quien ya ha trabajado para su empresa. */
  'WAGES_OWED',
  'PAYROLL_LIMIT',
  'BALANCE_REMAINING',
  'ORDERS_OPEN',
  'PASSKEY_REQUIRED',
  'CONFIRMATION_REQUIRED',
  'OWN_ACCOUNT',
  'RESERVATIONS_LIMIT',
  'SLOT_FULL',
  'PROFILE_REQUIRED',
  'JOB_CLOSED',
  'LIMIT_REACHED',
  'CONTENT_REJECTED',
  'PAYEE_UNAVAILABLE',
  'PAYER_UNAVAILABLE',
  'QUESTION_NOT_ALLOWED',
  'SHIFT_OVERLAP',
  'SHIFTS_UNPAID',
  'SALARY_BELOW_MINIMUM',
  'JOB_HAS_APPLICANTS',
  'COMPANY_UNSEEN',
  /** Otra cuenta ya tiene abierto un restaurante con ese nombre en esa dirección. */
  'VENUE_EXISTS',
  /** Con la verificación simulada nadie demuestra ser el dueño: recuperar así está cerrado. */
  'RECOVERY_CLOSED',
  'APP_OUTDATED',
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
  ACCOUNT_CLOSED: 403,
  MODE_DISABLED: 409,
  DEVICES_CHANGED: 409,
  INSUFFICIENT_FUNDS: 402,
  CARD_DECLINED: 402,
  PAYMENTS_HELD: 423,
  SPENDING_LIMIT: 409,
  TRANSFER_WAIT: 409,
  FUNDS_HELD: 409,
  WAGES_OWED: 409,
  PAYROLL_LIMIT: 409,
  BALANCE_REMAINING: 409,
  ORDERS_OPEN: 409,
  PASSKEY_REQUIRED: 403,
  CONFIRMATION_REQUIRED: 403,
  OWN_ACCOUNT: 403,
  RESERVATIONS_LIMIT: 409,
  SLOT_FULL: 409,
  PROFILE_REQUIRED: 409,
  JOB_CLOSED: 409,
  LIMIT_REACHED: 409,
  CONTENT_REJECTED: 422,
  PAYEE_UNAVAILABLE: 409,
  PAYER_UNAVAILABLE: 409,
  QUESTION_NOT_ALLOWED: 422,
  SHIFT_OVERLAP: 409,
  SHIFTS_UNPAID: 409,
  SALARY_BELOW_MINIMUM: 409,
  JOB_HAS_APPLICANTS: 409,
  COMPANY_UNSEEN: 409,
  VENUE_EXISTS: 409,
  RECOVERY_CLOSED: 409,
  APP_OUTDATED: 426,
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
  ACCOUNT_CLOSED: 'La cuenta está cerrada.',
  MODE_DISABLED: 'Este modo está desactivado.',
  DEVICES_CHANGED: 'Los dispositivos del destinatario han cambiado.',
  INSUFFICIENT_FUNDS: 'No hay saldo suficiente.',
  CARD_DECLINED: 'La tarjeta ha rechazado el pago.',
  PAYMENTS_HELD: 'Hemos parado tus envíos por seguridad.',
  SPENDING_LIMIT: 'Has llegado al tope de envíos de hoy o de este mes.',
  TRANSFER_WAIT:
    'Las transferencias a otros bancos se activan unos días después de abrir la cuenta.',
  FUNDS_HELD: 'Para sacar el dinero de esta cuenta, escribe a soporte.',
  WAGES_OWED: 'Deja en la cuenta lo que debes por turnos ya hechos.',
  PAYROLL_LIMIT: 'Has llegado al tope de lo que se paga en turnos en 24 horas.',
  BALANCE_REMAINING: 'Deja a cero tu cuenta de Banco y tus huchas antes de borrar la cuenta.',
  OWN_ACCOUNT: 'Te afecta a ti: lo tiene que llevar otra persona del equipo.',
  ORDERS_OPEN: 'Tienes pedidos con dinero pendiente.',
  PASSKEY_REQUIRED: 'Para gestionar una empresa hace falta una passkey.',
  CONFIRMATION_REQUIRED: 'Confirma que eres tú para seguir.',
  RESERVATIONS_LIMIT: 'Ya tienes el máximo de reservas activas.',
  SLOT_FULL: 'No queda sitio a esa hora.',
  PROFILE_REQUIRED: 'Hace falta el perfil profesional.',
  JOB_CLOSED: 'Esta oferta ya no admite candidaturas.',
  LIMIT_REACHED: 'Has llegado al máximo permitido.',
  CONTENT_REJECTED: 'El texto pide algo que no se puede pedir en LUMEN.',
  PAYEE_UNAVAILABLE: 'La otra persona no puede recibir el pago en su cuenta LUMEN.',
  PAYER_UNAVAILABLE: 'Para pagar necesitas una cuenta en Banco.',
  QUESTION_NOT_ALLOWED: 'Una de las preguntas no se puede hacer al seleccionar.',
  SHIFT_OVERLAP: 'Ya tienes un turno firmado a esa hora.',
  SHIFTS_UNPAID: 'Tu empresa tiene turnos firmados sin pagar.',
  SALARY_BELOW_MINIMUM: 'El sueldo de la oferta no llega al mínimo de ese día.',
  JOB_HAS_APPLICANTS: 'Ya hay personas inscritas: eso no se puede cambiar.',
  COMPANY_UNSEEN: 'La empresa no está visible ahora mismo.',
  VENUE_EXISTS: 'Ya hay un restaurante con ese nombre en esa dirección.',
  RECOVERY_CLOSED: 'Ahora no se puede recuperar la cuenta con el documento.',
  APP_OUTDATED: 'Actualiza LUMEN para seguir.',
  INTERNAL: 'Algo ha ido mal. Inténtalo de nuevo.',
};

export class LumenError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message?: string,
    public readonly fields?: { path: string; message: string }[],
    /** Segundos que hay que esperar para repetir, si se saben. */
    public readonly retryAfter?: number,
  ) {
    super(message ?? ERROR_MESSAGES[code]);
    this.name = 'LumenError';
  }
  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

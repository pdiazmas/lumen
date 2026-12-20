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

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  ERROR_MESSAGES,
  ERROR_STATUS,
  LumenError,
  type ErrorCode,
  type ErrorResponse,
} from '@lumen/contracts';
import type { NextFunction, Request, Response } from 'express';
import { databaseFailure, routeOf, safeError } from './logging';
import { randomUUID } from 'node:crypto';

/** Espera que se pide a quien supera un límite, si el contador no dice otra. */
const RETRY_AFTER_SECONDS = 60;
/** Espera que se pide cuando la base o el almacén no contestan. */
const UNAVAILABLE_RETRY_SECONDS = 5;

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};

/** Un rechazo a quien llama nunca es un fallo nuestro, aunque su código no esté en la tabla. */
const codeOf = (status: number): ErrorCode =>
  STATUS_TO_CODE[status] ?? (status >= 400 && status < 500 ? 'BAD_REQUEST' : 'INTERNAL');

/** Fallos de conexión de Node y de PostgreSQL: la avería es pasajera y repetir tiene sentido. */
const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  // Sin sitio o memoria para recodificar un archivo subido.
  'MEDIA_UNAVAILABLE',
  'PASSWORDS_BUSY',
  // Base en solo lectura (en mantenimiento o llena) o sin memoria.
  '25006',
  '53200',
  // Consulta cortada por tardar, espera de un bloqueo y servidor apagándose o arrancando.
  '57014',
  '55P03',
  '57P01',
  '57P02',
  '57P03',
  // Sin disco, sin conexiones libres en el servidor y conexión perdida.
  '53100',
  '53300',
  '08000',
  '08003',
  '08006',
]);
/** El almacén no contesta o contesta con un fallo suyo. */
const isStorageDown = (error: Error & { $metadata?: { httpStatusCode?: number } }) =>
  error.name === 'TimeoutError' || (error.$metadata?.httpStatusCode ?? 0) >= 500;

/** ¿Falla porque la base o el almacén no contestan? Mira también la causa que envuelve Drizzle. */
export function isUnavailable(error: unknown): boolean {
  if (error instanceof ServiceUnavailableException) return true;
  if (!(error instanceof Error)) return false;
  const { code } = error as { code?: unknown };
  return (
    (typeof code === 'string' && UNAVAILABLE_CODES.has(code)) ||
    databaseFailure(error) !== undefined ||
    isStorageDown(error) ||
    isUnavailable(error.cause)
  );
}

export function toErrorResponse(
  err: unknown,
  requestId?: string,
): { status: number; body: ErrorResponse } {
  let code: ErrorCode = 'INTERNAL';
  let fields: { path: string; message: string }[] | undefined;
  if (err instanceof LumenError) {
    code = err.code;
    fields = err.fields;
  } else if (err instanceof ThrottlerException) {
    code = 'RATE_LIMITED';
  } else if (err instanceof HttpException) {
    code = codeOf(err.getStatus());
  } else if (isBodyParserError(err)) {
    code = err.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
  }
  // Mensaje siempre genérico: nunca trazas ni detalles internos (regla de código 10).
  const body: ErrorResponse = {
    error: {
      code,
      message: ERROR_MESSAGES[code],
      ...(requestId ? { requestId } : {}),
      ...(fields ? { fields } : {}),
    },
  };
  return { status: code === 'INTERNAL' && isUnavailable(err) ? 503 : ERROR_STATUS[code], body };
}

function isBodyParserError(err: unknown): err is { type: string } {
  return (
    typeof err === 'object' && err !== null && typeof (err as { type?: unknown }).type === 'string'
  );
}

/** Un cuerpo roto falla antes de que la petición tenga identificador: se le da uno aquí. */
function requestIdOf(req: Request & { id?: string }, res: Response): string {
  const requestId = req.id ? String(req.id) : randomUUID();
  if (!res.getHeader('X-Request-Id')) res.setHeader('X-Request-Id', requestId);
  return requestId;
}

/** Cuándo repetir. Cada contador pone su cabecera con su nombre; los clientes solo entienden la estándar. */
function askToWait(res: Response, status: number, error: unknown) {
  if (status === 503) res.setHeader('Retry-After', UNAVAILABLE_RETRY_SECONDS);
  if (status !== 429 || res.getHeader('Retry-After')) return;
  const known = error instanceof LumenError ? error.retryAfter : undefined;
  res.setHeader('Retry-After', known ?? res.getHeader('Retry-After-ip') ?? RETRY_AFTER_SECONDS);
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errores');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();
    const { status, body } = toErrorResponse(exception, requestIdOf(req, res));
    if (status >= 500)
      this.logger.error({ error: safeError(exception), requestId: req.id }, 'Error interno');
    askToWait(res, status, exception);
    res.status(status).json(body);
  }
}

const rejected = new Logger('Peticiones');

/**
 * Manejador final de Express para errores anteriores a Nest (cuerpo demasiado grande, JSON roto). El
 * registro de peticiones aún no ha empezado: sin esta línea, su número no llevaría a ninguna parte.
 */
export function expressErrorHandler(
  err: unknown,
  req: Request & { id?: string },
  res: Response,
  next: NextFunction,
) {
  if (res.headersSent) return next(err);
  const requestId = requestIdOf(req, res);
  const { status, body } = toErrorResponse(err, requestId);
  rejected.log(
    {
      requestId,
      method: req.method,
      path: routeOf(req.originalUrl),
      status,
      code: body.error.code,
    },
    'Rechazada al entrar',
  );
  askToWait(res, status, err);
  res.status(status).json(body);
}

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  ERROR_MESSAGES,
  ERROR_STATUS,
  LumenError,
  type ErrorCode,
  type ErrorResponse,
} from '@lumen/contracts';
import type { NextFunction, Request, Response } from 'express';
import { safeError } from './logging';
import { randomUUID } from 'node:crypto';

/** Espera que se pide a quien supera un límite, si el contador no dice otra. */
const RETRY_AFTER_SECONDS = 60;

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
    code = STATUS_TO_CODE[err.getStatus()] ?? 'INTERNAL';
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
  return { status: ERROR_STATUS[code], body };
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
    // Cada contador pone su cabecera con su nombre; los clientes solo entienden la estándar.
    if (status === 429 && !res.getHeader('Retry-After')) {
      res.setHeader('Retry-After', res.getHeader('Retry-After-ip') ?? RETRY_AFTER_SECONDS);
    }
    res.status(status).json(body);
  }
}

/** Manejador final de Express para errores anteriores a Nest (cuerpo demasiado grande, JSON roto). */
export function expressErrorHandler(
  err: unknown,
  req: Request & { id?: string },
  res: Response,
  next: NextFunction,
) {
  if (res.headersSent) return next(err);
  const { status, body } = toErrorResponse(err, requestIdOf(req, res));
  res.status(status).json(body);
}

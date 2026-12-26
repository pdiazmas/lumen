import { APP_CONTRACT_HEADER } from '@lumen/contracts';
import {
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';

class LaterFieldsInterceptor implements NestInterceptor {
  constructor(private readonly fields: string[]) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.switchToHttp().getRequest<Request>().get(APP_CONTRACT_HEADER)) return next.handle();
    const known = (key: string, value: unknown) => (this.fields.includes(key) ? undefined : value);
    return next.handle().pipe(map((body: unknown) => JSON.parse(JSON.stringify(body, known))));
  }
}

/**
 * Datos que se añadieron después de repartir la primera app. Aquella rechaza la respuesta entera si
 * trae uno que no conoce (una lista de pagos programados sin abrir es un pago que no se puede
 * cancelar), y no manda la cabecera del contrato: a ella no se le envían (R10A-01, R10A-02).
 */
export const LaterFields = (...fields: string[]) =>
  UseInterceptors(new LaterFieldsInterceptor(fields));

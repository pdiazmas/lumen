import { Body, Injectable, PipeTransform, Query } from '@nestjs/common';
import { LumenError } from '@lumen/contracts';
import type { z } from 'zod';

/** Ningún contrato anida tanto; más allá solo hay cuerpos hechos para agotar la pila. */
const MAX_DEPTH = 64;

/**
 * Lo que no se admite en ningún cuerpo: el carácter nulo, que Postgres no guarda en un texto, y un
 * anidamiento sin fin. Se rechaza al entrar en vez de fallar después.
 */
function isUnacceptable(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (!value || typeof value !== 'object') return false;
  if (depth === MAX_DEPTH) return true;
  return Object.values(value).some((item) => isUnacceptable(item, depth + 1));
}

/** Valida con un esquema zod estricto y rechaza campos desconocidos (SEC-12). */
@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    if (isUnacceptable(value)) throw new LumenError('VALIDATION_FAILED');
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw new LumenError(
        'VALIDATION_FAILED',
        undefined,
        result.error.issues
          .slice(0, 20)
          .map((i) => ({ path: i.path.join('.') || '(raíz)', message: i.code })),
      );
    }
    return result.data;
  }
}

export const ZodBody = <T extends z.ZodType>(schema: T) => Body(new ZodPipe(schema));
export const ZodQuery = <T extends z.ZodType>(schema: T) => Query(new ZodPipe(schema));

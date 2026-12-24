import { Body, Injectable, PipeTransform, Query } from '@nestjs/common';
import { LumenError } from '@lumen/contracts';
import type { z } from 'zod';

/** Postgres no guarda el carácter nulo en un texto: se rechaza al entrar en vez de fallar al guardar. */
function hasNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some(hasNul);
  if (value && typeof value === 'object') return Object.values(value).some(hasNul);
  return false;
}

/** Valida con un esquema zod estricto y rechaza campos desconocidos (SEC-12). */
@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    if (hasNul(value)) throw new LumenError('VALIDATION_FAILED');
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

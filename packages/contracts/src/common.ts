import { z } from 'zod';

/** Identificadores opacos (UUID v7 generados en el servidor). */
export const IdSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const LocaleSchema = z.enum(['es', 'ca', 'en']);

/** Importes siempre en céntimos enteros (regla de Banco). */
export const MoneySchema = z
  .object({ amountCents: z.number().int().safe(), currency: z.literal('EUR') })
  .strict();

export const PaginationQuerySchema = z
  .object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() }).strict();
}

export const HealthResponseSchema = z
  .object({ status: z.literal('ok'), version: z.string(), pillars: z.array(z.string()) })
  .strict();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

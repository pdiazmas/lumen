import { z } from 'zod';

/** Identificadores opacos (UUID v7 generados en el servidor). */
export const IdSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
/** Día del calendario, `AAAA-MM-DD`. */
export const IsoDateSchema = z.iso.date();

/** Media de las valoraciones recibidas; sin valoraciones no hay resumen. */
export const RatingSummarySchema = z
  .object({ average: z.number().min(1).max(5), count: z.number().int().min(1) })
  .strict();
export type RatingSummary = z.infer<typeof RatingSummarySchema>;
export const STARS_MIN = 1;
export const STARS_MAX = 5;
export const StarsSchema = z.number().int().min(STARS_MIN).max(STARS_MAX);

export const LocaleSchema = z.enum(['es', 'ca', 'en']);
export type Locale = z.infer<typeof LocaleSchema>;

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

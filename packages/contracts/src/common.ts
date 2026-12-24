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

/**
 * Caracteres que no se ven (ancho cero, braille en blanco, relleno coreano) y los que cambian el
 * sentido de lectura, con los que «NEMUL» se pinta «LUMEN»; el de unión se queda: lo usan los emojis.
 */
export const INVISIBLE =
  /[\u200B\u2060\uFEFF\u2800\u115F\u1160\u3164\uFFA0\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Algo que se lee: una letra, un número, un signo o un emoji. */
const READABLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
/**
 * Texto corto de una persona: sin caracteres invisibles ni más de una línea en blanco seguida, y con
 * algo que leer.
 */
export const visibleText = (max: number, min = 1) =>
  z
    .string()
    .transform((text) =>
      text
        .replace(INVISIBLE, '')
        .replace(/[^\S\n]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
    )
    .pipe(z.string().min(min).max(max).regex(READABLE));

/** Texto de una sola línea: sin caracteres invisibles, saltos ni espacios de más. */
export const lineText = (max: number, min = 0) =>
  z
    .string()
    .transform((text) => text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        .refine((text) => !text || READABLE.test(text)),
    );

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

import { z } from 'zod';
import { parseResponse } from './response';

/** Identificadores opacos (UUID v7 generados en el servidor). */
export const IdSchema = z.uuid().toLowerCase();
/**
 * Un instante. Los años que PostgreSQL no guarda o que solo salen de un reloj roto se rechazan al
 * entrar: si no, fallaría la consulta.
 */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true }).refine((text) => {
  const year = new Date(text).getUTCFullYear();
  return year >= 1970 && year <= 9999;
});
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
 * Caracteres que no se ven (ancho cero, guion opcional, braille en blanco, relleno coreano) y los que cambian el
 * sentido de lectura, con los que «NEMUL» se pinta «LUMEN»; el de unión se queda: lo usan los emojis.
 */
export const INVISIBLE =
  /[\u00AD\u061C\u200B\u2060\uFEFF\u2800\u115F\u1160\u3164\uFFA0\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Medio emoji: Postgres no lo guarda en JSON. */
const LONE_SURROGATE = /\p{Surrogate}/gu;
/** Algo que se lee: una letra, un número, un signo o un emoji. */
const READABLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
const tidy = (text: string) =>
  text
    .replace(LONE_SURROGATE, '')
    .replace(INVISIBLE, '')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
/** Lo opcional que no tiene nada que leer es no haber puesto nada. */
const readableOrBlank = (text: string) => (READABLE.test(text) ? text : '');

/** Un texto que se puede dejar en blanco, con la misma limpieza que `visibleText`. */
export const optionalText = (max: number) =>
  z
    .string()
    .transform((text) => readableOrBlank(tidy(text)))
    .pipe(z.string().max(max))
    .meta({ maxLength: max });

/**
 * Una nota para quien trabaja con prisa, que también puede quedar en blanco: todo seguido, porque
 * con saltos de línea una sola tarjeta taparía las demás.
 */
export const optionalNote = (max: number) =>
  z
    .string()
    .transform((text) => readableOrBlank(tidy(text)).replace(/\s+/g, ' '))
    .pipe(z.string().max(max))
    .meta({ maxLength: max });

/**
 * Texto corto de una persona: sin caracteres invisibles, medios emojis (la base no los admite) ni más
 * de una línea en blanco seguida, y con algo que leer.
 */
export const visibleText = (max: number, min = 1) =>
  z
    .string()
    .transform(tidy)
    .pipe(z.string().min(min).max(max).regex(READABLE))
    // Lo que se declara en OpenAPI: la transformación esconde los topes de dentro.
    .meta({ minLength: min, maxLength: max });

/**
 * Una lista que llega del servidor, elemento a elemento: lo que esta versión de la app no conoce (un
 * tipo de aviso, un estado más nuevo) se descarta y el resto se enseña. Los campos de más de un
 * elemento, a cualquier profundidad, no lo descartan.
 */
export const knownOnly = <T extends z.ZodType>(item: T) =>
  z.array(z.unknown()).transform((list) =>
    list.flatMap((entry): z.infer<T>[] => {
      try {
        return [parseResponse(item, entry)];
      } catch {
        return [];
      }
    }),
  );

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

export const HealthResponseSchema = z
  .object({ status: z.literal('ok'), version: z.string(), pillars: z.array(z.string()) })
  .strict();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

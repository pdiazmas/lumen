import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { SocialCardSchema } from './social';
import { ReportReasonSchema } from './messaging';
import { BlockRequestSchema } from './safety';

/** Palabras ocultas: hasta 100, de 1 a 30 caracteres (m-soc-seguridad, SOC-24). */
export const HIDDEN_WORDS_MAX = 100;
export const HIDDEN_WORD_MAX = 30;
/** «Limitar interacciones»: solo comentan quienes te siguen desde hace al menos 7 días. */
export const LIMIT_DAYS_OPTIONS = [1, 7, 14, 28] as const;
export const OLD_FOLLOWER_DAYS = 7;
export const RESTRICTED_MAX = 1000;

/** Quién puede comentar, etiquetarte o repostear tu contenido. «seguidores» = quien te sigue. */
export const AudienceSettingSchema = z.enum(['todos', 'seguidores', 'nadie']);
export type AudienceSetting = z.infer<typeof AudienceSettingSchema>;

/** Cuánto contenido sensible aparece en Explorar y Reels (SOC-36). */
export const SensitiveLevelSchema = z.enum(['menos', 'estandar', 'mas']);
export type SensitiveLevel = z.infer<typeof SensitiveLevelSchema>;

/**
 * Quita acentos, mayúsculas y letras de adorno («Tonto», «tontó» y «ｔｏｎｔｏ» ocultan lo mismo), pero
 * la ñ es otra letra.
 */
export const normalizeWord = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/([nN]\u0303)|\p{M}/gu, '$1')
    .normalize('NFC')
    .toLowerCase();

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Si un texto lleva alguna de unas palabras ya normalizadas. Se comparan palabras enteras, también
 * en plural: ocultar «ano» no oculta «verano».
 */
export function containsWord(text: string, words: string[]): boolean {
  const normalized = normalizeWord(text);
  return words.some((word) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u').test(
      normalized,
    ),
  );
}

const HiddenWordSchema = z.string().trim().min(1).max(HIDDEN_WORD_MAX).transform(normalizeWord);

export const SafetySettingsSchema = z
  .object({
    hiddenWords: z
      .array(HiddenWordSchema)
      .max(HIDDEN_WORDS_MAX)
      .transform((words) => [...new Set(words)]),
    comments: AudienceSettingSchema,
    tags: AudienceSettingSchema,
    reposts: AudienceSettingSchema,
    sensitive: SensitiveLevelSchema,
    /** Ocultar los recuentos de me gusta de las publicaciones de otros. */
    hideLikeCounts: z.boolean(),
  })
  .strict();
export type SafetySettings = z.infer<typeof SafetySettingsSchema>;

/** Cambiar los controles: solo lo que cambia. */
export const SafetyUpdateSchema = SafetySettingsSchema.partial();
export type SafetyUpdate = z.infer<typeof SafetyUpdateSchema>;

export const SAFETY_DEFAULTS: SafetySettings = {
  hiddenWords: [],
  comments: 'todos',
  tags: 'todos',
  reposts: 'todos',
  sensitive: 'estandar',
  hideLikeCounts: false,
};

export const SafetyOverviewSchema = z
  .object({
    settings: SafetySettingsSchema,
    restricted: z.number().int(),
    /** Fin de «Limitar interacciones», o nulo si no está activo. */
    limitUntil: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type SafetyOverview = z.infer<typeof SafetyOverviewSchema>;

export const LimitRequestSchema = z
  .object({
    days: z
      .number()
      .int()
      .refine((d) => (LIMIT_DAYS_OPTIONS as readonly number[]).includes(d))
      .nullable(),
  })
  .strict();
export type LimitRequest = z.infer<typeof LimitRequestSchema>;

/** Restringir a una cuenta: el mismo cuerpo que bloquear. */
export const RestrictRequestSchema = BlockRequestSchema;
export type RestrictRequest = z.infer<typeof RestrictRequestSchema>;

export const RestrictedListSchema = z.object({ accounts: z.array(SocialCardSchema) }).strict();
export type RestrictedList = z.infer<typeof RestrictedListSchema>;

/** Denunciar una publicación, un comentario, una historia, un evento o una cuenta (SOC-24). */
export const SocialReportSchema = z
  .object({
    kind: z.enum(['publicacion', 'comentario', 'historia', 'evento', 'cuenta']),
    targetId: IdSchema,
    reason: ReportReasonSchema,
  })
  .strict();
export type SocialReport = z.infer<typeof SocialReportSchema>;

export const ReportResultSchema = z.object({ id: IdSchema }).strict();

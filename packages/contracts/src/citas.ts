import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { PublicProfileSchema } from './identity';
import { ReportRequestSchema } from './messaging';

/** Perfil de Citas (CIT-01): entre 3 y 6 fotos donde se vea la cara (m-cit-crear-perfil). */
export const DATING_PHOTOS_MIN = 3;
export const DATING_PHOTOS_MAX = 6;
/** Entre una y tres preguntas respondidas. */
export const DATING_ANSWERS_MAX = 3;
export const ANSWER_TEXT_MAX = 225;
/** Respuestas de voz: medio minuto como máximo. */
export const VOICE_ANSWER_MAX_SECONDS = 30;
export const MAX_VOICE_BYTES = 5 * 1024 * 1024;
export const DATING_JOB_MAX = 60;
export const DATING_CITY_MAX = 60;
/** Preferencias de búsqueda (CIT-34). */
export const DATING_AGE_MIN = 18;
export const DATING_AGE_MAX = 99;
export const DATING_DISTANCE_MAX_KM = 160;

/** Qué se busca (CIT-02, m-cit-alta). */
export const IntentionSchema = z.enum(['pareja', 'casual', 'nolose', 'amistad']);
export type Intention = z.infer<typeof IntentionSchema>;

export const GenderSchema = z.enum(['mujer', 'hombre', 'no-binario']);
export type Gender = z.infer<typeof GenderSchema>;

/** Preguntas del perfil; el texto de cada una está en las traducciones de la app. */
export const PROMPTS = [
  'domingo',
  'peor-cita',
  'me-conquistas',
  'no-negociable',
  'plan-ideal',
  'dato-curioso',
  'cancion',
  'viaje',
] as const;
export const PromptSchema = z.enum(PROMPTS);
export type Prompt = z.infer<typeof PromptSchema>;

/** Respuesta en texto, foto o voz (CIT-01). La foto o el audio se suben antes. */
export const AnswerInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      prompt: PromptSchema,
      kind: z.literal('texto'),
      text: z.string().trim().min(1).max(ANSWER_TEXT_MAX),
    })
    .strict(),
  z.object({ prompt: PromptSchema, kind: z.literal('foto'), mediaId: IdSchema }).strict(),
  z.object({ prompt: PromptSchema, kind: z.literal('voz'), mediaId: IdSchema }).strict(),
]);
export type AnswerInput = z.infer<typeof AnswerInputSchema>;

/** Fecha de nacimiento (AAAA-MM-DD); la edad se calcula y debe ser de 18 o más. */
export const BirthDateSchema = z.iso.date();

/** Años cumplidos el día `today` por alguien nacido el `birthDate` (AAAA-MM-DD). */
export function ageOn(birthDate: string, today: Date): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  const beforeBirthday =
    today.getUTCMonth() + 1 < month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() < day);
  return today.getUTCFullYear() - year - (beforeBirthday ? 1 : 0);
}

const unique = <T>(items: T[]) => new Set(items).size === items.length;

/** Primer mensaje predefinido (CIT-11): una pregunta de 140 caracteres como máximo. */
export const OPENER_MAX = 140;
const OpenerSchema = z.string().trim().min(1).max(OPENER_MAX);

export const DatingProfileInputSchema = z
  .object({
    birthDate: BirthDateSchema,
    gender: GenderSchema,
    intention: IntentionSchema,
    job: z.string().trim().max(DATING_JOB_MAX),
    city: z.string().trim().max(DATING_CITY_MAX),
    photoIds: z
      .array(IdSchema)
      .min(DATING_PHOTOS_MIN)
      .max(DATING_PHOTOS_MAX)
      .refine(unique, 'Fotos repetidas'),
    answers: z
      .array(AnswerInputSchema)
      .min(1)
      .max(DATING_ANSWERS_MAX)
      .refine((answers) => unique(answers.map((a) => a.prompt)), 'Preguntas repetidas'),
    /** Pregunta propia que responde cada match para empezar (CIT-11). */
    opener: OpenerSchema.nullable().default(null),
  })
  .strict();
export type DatingProfileInput = z.infer<typeof DatingProfileInputSchema>;

/** Foto o nota de voz de Citas, ya limpia. */
export const DatingMediaSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(['foto', 'voz']),
    /** Solo en las notas de voz. */
    durationMs: z.number().int().nullable(),
  })
  .strict();
export type DatingMedia = z.infer<typeof DatingMediaSchema>;

export const DatingAnswerSchema = z
  .object({
    prompt: PromptSchema,
    kind: z.enum(['texto', 'foto', 'voz']),
    text: z.string().nullable(),
    media: DatingMediaSchema.nullable(),
  })
  .strict();
export type DatingAnswer = z.infer<typeof DatingAnswerSchema>;

export const DatingProfileSchema = PublicProfileSchema.extend({
  age: z.number().int(),
  /** Solo en el perfil propio. */
  birthDate: BirthDateSchema.nullable(),
  gender: GenderSchema,
  intention: IntentionSchema,
  job: z.string(),
  city: z.string(),
  photos: z.array(IdSchema),
  answers: z.array(DatingAnswerSchema),
  opener: z.string().nullable(),
  /** Lo completo que está el perfil, de 0 a 100 (m-cit-mi-perfil). */
  completeness: z.number().int().min(0).max(100),
  own: z.boolean(),
}).strict();
export type DatingProfile = z.infer<typeof DatingProfileSchema>;

/** A quién quieres ver (CIT-34, m-cit-preferencias). */
export const DatingPreferencesSchema = z
  .object({
    interestedIn: z.array(GenderSchema).min(1).max(3).refine(unique, 'Géneros repetidos'),
    ageMin: z.number().int().min(DATING_AGE_MIN).max(DATING_AGE_MAX),
    ageMax: z.number().int().min(DATING_AGE_MIN).max(DATING_AGE_MAX),
    maxDistanceKm: z.number().int().min(1).max(DATING_DISTANCE_MAX_KM),
    /** Mostrar gente algo fuera del rango si se acaban los perfiles. */
    expandRange: z.boolean(),
  })
  .strict()
  .refine((p) => p.ageMin <= p.ageMax, { path: ['ageMax'] });
export type DatingPreferences = z.infer<typeof DatingPreferencesSchema>;

/** Portada de Citas: sin identidad verificada no se entra (CIT-03); sin perfil, alta. */
export const DatingStatusSchema = z
  .object({
    verified: z.boolean(),
    profile: DatingProfileSchema.nullable(),
    preferences: DatingPreferencesSchema,
  })
  .strict();
export type DatingStatus = z.infer<typeof DatingStatusSchema>;

/** Ubicación aproximada para calcular distancias: se redondea a unos 1 km y nunca se muestra. */
export const LocationUpdateSchema = z
  .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
  .strict();
export type LocationUpdate = z.infer<typeof LocationUpdateSchema>;

/** Like con comentario (CIT-06): 140 caracteres como máximo. */
export const LIKE_COMMENT_MAX = 140;
/** Like destacado (CIT-07): uno gratis cada semana. */
export const SUPERLIKES_PER_WEEK = 1;

/** Lo que gusta de un perfil: una foto o una respuesta (CIT-06). */
export const LikedItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('foto'), mediaId: IdSchema }).strict(),
  z.object({ kind: z.literal('respuesta'), prompt: PromptSchema }).strict(),
]);
export type LikedItem = z.infer<typeof LikedItemSchema>;

export const LikeRequestSchema = z
  .object({
    targetId: IdSchema,
    item: LikedItemSchema.nullable(),
    comment: z.string().trim().min(1).max(LIKE_COMMENT_MAX).nullable(),
    superlike: z.boolean(),
  })
  .strict();
export type LikeRequest = z.infer<typeof LikeRequestSchema>;

export const LikeResultSchema = z
  .object({
    /** El interés es mutuo: ya hay match (CIT-10). */
    match: z.boolean(),
    superlikesLeft: z.number().int().min(0),
  })
  .strict();
export type LikeResult = z.infer<typeof LikeResultSchema>;

export const PassRequestSchema = z.object({ targetId: IdSchema }).strict();
export type PassRequest = z.infer<typeof PassRequestSchema>;

/** Perfil sugerido (CIT-05), con la distancia en kilómetros enteros si las dos ubicaciones se conocen. */
export const DiscoverCardSchema = z
  .object({ profile: DatingProfileSchema, distanceKm: z.number().int().min(1).nullable() })
  .strict();
export type DiscoverCard = z.infer<typeof DiscoverCardSchema>;

export const DiscoverSchema = z
  .object({ cards: z.array(DiscoverCardSchema), superlikesLeft: z.number().int().min(0) })
  .strict();
export type Discover = z.infer<typeof DiscoverSchema>;

/** Match (CIT-10): lo que te gustó de su perfil y lo que le gustó del tuyo, con sus mensajes. */
export const MatchSchema = z
  .object({
    profile: DatingProfileSchema,
    matchedAt: IsoDateTimeSchema,
    /** Lo que le gustó de tu perfil, o null si le gustó el perfil entero. */
    theirItem: LikedItemSchema.nullable(),
    theirComment: z.string().nullable(),
  })
  .strict();
export type Match = z.infer<typeof MatchSchema>;

export const MatchesSchema = z
  .object({
    matches: z.array(MatchSchema),
    /** Personas que te han dado like y aún no has contestado (salen antes en Descubrir). */
    likesReceived: z.number().int().min(0),
  })
  .strict();
export type Matches = z.infer<typeof MatchesSchema>;

/** Denuncia de un perfil de Citas (CIT-24); la revisa una persona del equipo (TRV-22). */
export const DatingReportReasonSchema = z.enum([
  'perfil-falso',
  'fotos',
  'mensajes',
  'acoso',
  'menor',
  'estafa',
  'otro',
]);
export type DatingReportReason = z.infer<typeof DatingReportReasonSchema>;
export const DATING_REPORT_DETAILS_MAX = 500;

export const DatingReportSchema = z
  .object({
    targetId: IdSchema,
    reason: DatingReportReasonSchema,
    details: z.string().trim().min(1).max(DATING_REPORT_DETAILS_MAX).nullable(),
    /** Últimos mensajes del chat de Citas, solo si quien denuncia decide adjuntarlos. */
    messages: ReportRequestSchema.shape.messages,
  })
  .strict();
export type DatingReport = z.infer<typeof DatingReportSchema>;

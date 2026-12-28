import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, visibleText } from './common';
import { hasContactDetails } from './contact-details';
import { PhoneSchema, PublicProfileSchema } from './identity';
import { ReportRequestSchema } from './messaging';
import { PurchaseSchema, type PlusTier } from './plus';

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
const clampAge = (age: number) => Math.min(DATING_AGE_MAX, Math.max(DATING_AGE_MIN, age));
/** Edades que se proponen a quien aún no ha elegido: unos años arriba y abajo de la suya. */
export const datingAgeRange = (age: number) => ({
  ageMin: clampAge(age - 5),
  ageMax: clampAge(age + 8),
});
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
/** Lo que leen desconocidos no lleva teléfonos, enlaces ni usuarios de otras redes (CIT-24). */
const withoutContact = (text: z.ZodType<string, string>) =>
  text.refine((value) => !hasContactDetails(value), 'Sin datos de contacto');

export const AnswerInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      prompt: PromptSchema,
      kind: z.literal('texto'),
      text: withoutContact(visibleText(ANSWER_TEXT_MAX)),
    })
    .strict(),
  z.object({ prompt: PromptSchema, kind: z.literal('foto'), mediaId: IdSchema }).strict(),
  z.object({ prompt: PromptSchema, kind: z.literal('voz'), mediaId: IdSchema }).strict(),
]);
export type AnswerInput = z.infer<typeof AnswerInputSchema>;

/**
 * Fecha de nacimiento (AAAA-MM-DD); la edad se calcula y debe ser de 18 o más. Se fija al crear el
 * perfil: después no se cambia, porque decide quién ve a quién.
 */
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
const OpenerSchema = withoutContact(visibleText(OPENER_MAX));

/** A quién quieres ver (CIT-34, m-cit-preferencias). */
export const DatingPreferencesSchema = z
  .object({
    interestedIn: z.array(GenderSchema).min(1).max(3).refine(unique, 'Géneros repetidos'),
    ageMin: z.number().int().min(DATING_AGE_MIN).max(DATING_AGE_MAX),
    ageMax: z.number().int().min(DATING_AGE_MIN).max(DATING_AGE_MAX),
    maxDistanceKm: z.number().int().min(1).max(DATING_DISTANCE_MAX_KM),
    /** Mostrar gente algo fuera del rango si se acaban los perfiles. */
    expandRange: z.boolean(),
    /** Filtro de Plus por intención (CIT-30); vacío, todas. */
    intentions: z.array(IntentionSchema).max(4).refine(unique, 'Intenciones repetidas').default([]),
  })
  .strict()
  .refine((p) => p.ageMin <= p.ageMax, { path: ['ageMax'] });
export type DatingPreferences = z.infer<typeof DatingPreferencesSchema>;

/** Versión del texto del consentimiento de datos sensibles de Citas (NUC-23). */
export const DATING_CONSENT_VERSION = '2026-12-27';

/** Aceptar el texto de ahora quien aceptó uno anterior: lleva su versión, que es la que se ha leído. */
export const DatingConsentSchema = z
  .object({ version: z.literal(DATING_CONSENT_VERSION) })
  .strict();
export type DatingConsent = z.infer<typeof DatingConsentSchema>;

export const DatingProfileInputSchema = z
  .object({
    birthDate: BirthDateSchema,
    gender: GenderSchema,
    intention: IntentionSchema,
    job: z.literal('').or(withoutContact(visibleText(DATING_JOB_MAX))),
    city: z.literal('').or(withoutContact(visibleText(DATING_CITY_MAX))),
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
    /**
     * Consentimiento explícito para tratar la orientación (género y a quién quieres ver) y las
     * fotos en Citas (RGPD art. 9.2.a, CUM-01). Obligatorio al crear el perfil; se retira borrándolo.
     */
    sensitiveConsent: z.literal(true).optional(),
    /** A quién quieres ver, si se guarda a la vez: al crear el perfil, para no enseñarlo sin ellas. */
    preferences: DatingPreferencesSchema.optional(),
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

/**
 * Un perfil de Citas. En el propio y en el de un match, `accountId`, `username` y `displayName` son
 * los de la cuenta; en los demás, el id del perfil (vale en todas las rutas de Citas y en ninguna
 * otra), sin usuario y con el nombre de pila: así no se llega a su Social sin match.
 */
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

/** Planes de Citas (CIT-30). La compra es simulada: no se cobra nada. */
export const DatingPlanSchema = z.enum(['gratis', 'plus', 'premium']);
export type DatingPlan = z.infer<typeof DatingPlanSchema>;

export interface PlanPerks {
  /** Likes destacados cada 7 días (CIT-07). */
  superlikesPerWeek: number;
  /** Ver quién te ha dado like (CIT-09). */
  seeLikes: boolean;
  /** Filtrar por intención. */
  filters: boolean;
  /** Tus likes salen antes que los demás en Descubrir. */
  priority: boolean;
  /** Precio que se enseñaría, en céntimos al mes. */
  priceCents: number;
}

export const PLAN_PERKS: Record<DatingPlan, PlanPerks> = {
  gratis: { superlikesPerWeek: 1, seeLikes: false, filters: false, priority: false, priceCents: 0 },
  plus: { superlikesPerWeek: 5, seeLikes: true, filters: true, priority: false, priceCents: 1499 },
  premium: {
    superlikesPerWeek: 10,
    seeLikes: true,
    filters: true,
    priority: true,
    priceCents: 2999,
  },
};

export const DATING_PRODUCTS: Record<Exclude<DatingPlan, 'gratis'>, string> = {
  plus: 'citas.plus.mensual',
  premium: 'citas.premium.mensual',
};

/** El plan de Citas que da cada nivel de LUMEN Plus (NUC-21). */
export const PLUS_DATING_PLAN: Record<PlusTier, DatingPlan> = {
  gratis: 'gratis',
  plus: 'plus',
  total: 'premium',
};

/** Un plan de pago llega con su compra, que confirma el servidor. */
export const PlanChangeSchema = z
  .object({ plan: DatingPlanSchema, purchase: PurchaseSchema.optional() })
  .strict()
  .refine((c) => c.plan === 'gratis' || c.purchase, {
    path: ['purchase'],
    message: 'Falta la compra del plan.',
  });
export type PlanChange = z.infer<typeof PlanChangeSchema>;

/** Pausar el perfil y modo incógnito (CIT-28). */
export const DatingVisibilitySchema = z
  .object({
    /** No sales en Descubrir, pero conservas tus matches. */
    paused: z.boolean(),
    /** Solo te ven las personas a las que has dado like. */
    incognito: z.boolean(),
  })
  .strict();
export type DatingVisibility = z.infer<typeof DatingVisibilitySchema>;

/** Portada de Citas: sin identidad verificada no se entra (CIT-03); sin perfil, alta. */
export const DatingStatusSchema = z
  .object({
    verified: z.boolean(),
    /** Moderación ha retirado su perfil: no se puede usar Citas, tenga perfil o no. */
    removed: z.boolean().optional(),
    profile: DatingProfileSchema.nullable(),
    preferences: DatingPreferencesSchema,
    visibility: DatingVisibilitySchema,
    /** Hay una ubicación aproximada guardada, con la que se miden las distancias. */
    located: z.boolean().default(false),
    /** Plan con el que cuentan las ventajas: el mejor entre el de Citas y el de LUMEN Plus. */
    plan: DatingPlanSchema,
    /** El plan viene de LUMEN Plus, no de una compra en Citas. */
    planFromPlus: z.boolean(),
    /** El plan que se paga en Citas, aunque LUMEN Plus dé uno igual o mejor. */
    ownPlan: DatingPlanSchema.default('gratis'),
    /** Una medida de moderación sobre la cuenta la esconde a los demás: ni ve ni la ven. */
    restricted: z.boolean().default(false),
    /** La retirada viene de una cuenta anterior con el mismo correo o teléfono, y caduca. */
    removedBefore: z.boolean().default(false),
    /** Borró su perfil hace poco: el nuevo lleva la misma fecha de nacimiento y el mismo género. */
    former: z
      .object({ birthDate: BirthDateSchema, gender: GenderSchema })
      .strict()
      .nullable()
      .default(null),
    /** Aceptó un texto anterior del consentimiento: se le pide el de ahora antes de seguir (NUC-23). */
    consentPending: z.boolean().default(false),
  })
  .strict();
export type DatingStatus = z.infer<typeof DatingStatusSchema>;

/** Ubicación para calcular distancias: se guarda en una cuadrícula de unos 5 km y nunca se muestra. */
export const LocationUpdateSchema = z
  .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
  .strict();
export type LocationUpdate = z.infer<typeof LocationUpdateSchema>;

/** Like con comentario (CIT-06): 140 caracteres como máximo. */
export const LIKE_COMMENT_MAX = 140;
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
    comment: withoutContact(visibleText(LIKE_COMMENT_MAX)).nullable(),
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
  // `distanceKm` es el tope del tramo («a menos de…»), no la distancia exacta (SEG-64).
  .object({
    profile: DatingProfileSchema,
    distanceKm: z.number().int().min(1).nullable(),
    /** Te ha dado un like destacado (CIT-07). */
    superlike: z.boolean().default(false),
    /** Qué le gustó y qué te dice con ese like destacado. */
    liked: z
      .object({ item: LikedItemSchema.nullable(), comment: z.string().nullable() })
      .strict()
      .nullable()
      .default(null),
    /** Se sabe dónde está, y es más lejos que el último tramo. */
    far: z.boolean().default(false),
  })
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
    /** Lo que te gustó de su perfil y lo que le escribiste. */
    myItem: LikedItemSchema.nullable().default(null),
    myComment: z.string().nullable().default(null),
  })
  .strict();
export type Match = z.infer<typeof MatchSchema>;

/** Con quién hay match, sin tope: decide si el chat de Citas con cada persona sigue abierto. */
export const MatchIdsSchema = z
  .object({
    accountIds: z.array(IdSchema),
    /** De esas, con quién se conserva el chat pero no admite mensajes nuevos. */
    suspended: z.array(IdSchema).default([]),
  })
  .strict();
export type MatchIds = z.infer<typeof MatchIdsSchema>;

/** Con quién hubo match hace menos de 30 días: se puede denunciar aunque ya no se vea. */
export const EndedMatchesSchema = z
  .object({
    people: z.array(
      PublicProfileSchema.extend({
        endedAt: IsoDateTimeSchema,
        /** Quien mira ya la ha denunciado. */
        reported: z.boolean().default(false),
        /** Sigue habiendo match, pero ahora no se puede ver a esa persona; `endedAt` es el del match. */
        paused: z.boolean().default(false),
      }).strict(),
    ),
  })
  .strict();
export type EndedMatches = z.infer<typeof EndedMatchesSchema>;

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
    details: visibleText(DATING_REPORT_DETAILS_MAX).nullable(),
    /** Últimos mensajes del chat de Citas, solo si quien denuncia decide adjuntarlos. */
    messages: ReportRequestSchema.shape.messages,
  })
  .strict();
export type DatingReport = z.infer<typeof DatingReportSchema>;

/** Like recibido (CIT-09). Sin Plus no se ve de quién es ni qué le gustó. */
export const ReceivedLikeSchema = z
  .object({
    profile: DatingProfileSchema.nullable(),
    item: LikedItemSchema.nullable(),
    comment: z.string().nullable(),
    superlike: z.boolean(),
    likedAt: IsoDateTimeSchema,
  })
  .strict();
export type ReceivedLike = z.infer<typeof ReceivedLikeSchema>;

export const ReceivedLikesSchema = z
  .object({ visible: z.boolean(), likes: z.array(ReceivedLikeSchema) })
  .strict();
export type ReceivedLikes = z.infer<typeof ReceivedLikesSchema>;

/** Teléfonos de la agenda, solo para buscar sus cuentas: no se guardan (CIT-36). */
export const MAX_HIDDEN_CONTACTS = 5000;
export const HiddenContactsSchema = z
  .object({ phones: z.array(PhoneSchema).max(MAX_HIDDEN_CONTACTS) })
  .strict();
export type HiddenContacts = z.infer<typeof HiddenContactsSchema>;

export const HidePersonSchema = z.object({ accountId: IdSchema }).strict();
export type HidePerson = z.infer<typeof HidePersonSchema>;

/** A quién te ocultas: cuántos contactos de tu agenda y qué personas concretas (CIT-36). */
export const DatingHiddenSchema = z
  .object({ contacts: z.number().int().min(0), people: z.array(PublicProfileSchema) })
  .strict();
export type DatingHidden = z.infer<typeof DatingHiddenSchema>;

/** Lo que soporte ve de Citas en el caso de una persona: para una baja o una retirada heredada. */
export const StaffDatingSchema = z
  .object({
    plan: z
      .object({
        plan: DatingPlanSchema.exclude(['gratis']),
        since: IsoDateTimeSchema,
        /** Si lo ha dejado, cuándo. */
        leftAt: IsoDateTimeSchema.nullable(),
      })
      .strict()
      .nullable(),
    /** Fuera de Citas por una cuenta anterior con su contacto, y hasta cuándo. */
    inheritedUntil: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type StaffDating = z.infer<typeof StaffDatingSchema>;

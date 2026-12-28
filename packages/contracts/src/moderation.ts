import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, knownOnly, LocaleSchema, visibleText } from './common';
import type { DatingReportReason } from './citas';
import { ReportReasonSchema, type ReportReason } from './messaging';
import { PillarSchema } from './pillars';
import type { OpenedMedia } from './storage';
import type { JobReport } from './trabajo';

/**
 * Moderación del Núcleo (TRV-07, CUM-02): una cola común para lo que denuncian las personas, lo
 * que detecta la revisión automática y los avisos de contenido ilegal de la Ley de Servicios
 * Digitales. Cada pilar sigue guardando sus denuncias; aquí se abre un caso por contenido.
 */
export const ModerationOriginSchema = z.union([PillarSchema, z.literal('nucleo')]);
export type ModerationOrigin = z.infer<typeof ModerationOriginSchema>;

/**
 * Qué se denuncia. `mensajes` son textos que quien denuncia decidió adjuntar del chat; `enlace`,
 * la dirección que da un aviso de la DSA cuando aún no se sabe a qué contenido apunta.
 */
export const MODERATION_TARGETS = [
  'cuenta',
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'evento',
  'producto',
  'tienda',
  'oferta',
  'resena',
  'respuesta',
  'local',
  'lista',
  'mensajes',
  'enlace',
] as const;
export const ModerationTargetSchema = z.enum(MODERATION_TARGETS);
export type ModerationTarget = z.infer<typeof ModerationTargetSchema>;
/** Lo que se puede retirar por separado, sin tocar la cuenta. */
export const REMOVABLE_TARGETS: readonly ModerationTarget[] = [
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'evento',
  'producto',
  'tienda',
  'oferta',
  'resena',
  'respuesta',
  'local',
  'lista',
];

/** Motivos comunes a todos los pilares (d-trv-denunciar). Cada pilar traduce los suyos. */
export const MODERATION_REASONS = [
  'acoso',
  'suplantacion',
  'fraude',
  'sexual',
  'odio',
  'discriminacion',
  'menor',
  'ilegal',
  'spam',
  'otro',
] as const;
export const ModerationReasonSchema = z.enum(MODERATION_REASONS);
export type ModerationReason = z.infer<typeof ModerationReasonSchema>;

/** Motivos de las denuncias del chat y de Social en la cola común. */
export const FROM_REPORT_REASON: Record<ReportReason, ModerationReason> = {
  spam: 'spam',
  harassment: 'acoso',
  scam: 'fraude',
  explicit: 'sexual',
  other: 'otro',
};

/** Denuncia de una reseña, de su respuesta, de un restaurante o de una lista: solo el motivo. */
export const ReviewReportSchema = z.object({ reason: ReportReasonSchema }).strict();
export type ReviewReport = z.infer<typeof ReviewReportSchema>;

/** Motivos de las denuncias de Citas en la cola común. */
export const FROM_DATING_REASON: Record<DatingReportReason, ModerationReason> = {
  'perfil-falso': 'suplantacion',
  fotos: 'sexual',
  mensajes: 'acoso',
  acoso: 'acoso',
  menor: 'menor',
  estafa: 'fraude',
  otro: 'otro',
};

/** Motivos de las denuncias de ofertas de Trabajo en la cola común. */
export const FROM_JOB_REASON: Record<JobReport['reason'], ModerationReason> = {
  'pide-dinero': 'fraude',
  'pide-datos': 'fraude',
  falsa: 'fraude',
  discriminatoria: 'discriminacion',
};

/** Cómo llegó el caso: denuncia de una persona, revisión automática o aviso de la DSA (art. 16). */
export const DetectionSchema = z.enum(['usuario', 'automatica', 'aviso']);
export type Detection = z.infer<typeof DetectionSchema>;

/**
 * Decisiones posibles (d-adm-moderacion). `restringir` deja de mostrar la cuenta a los demás;
 * `cerrar` cierra la cuenta y sus sesiones. Ninguna se toma sin una persona del equipo.
 */
export const DECISION_ACTIONS = [
  'retirar',
  'restringir',
  'cerrar',
  'avisar',
  'sin-infraccion',
] as const;
export const DecisionActionSchema = z.enum(DECISION_ACTIONS);
export type DecisionAction = z.infer<typeof DecisionActionSchema>;

/** Si la medida tiene sentido en ese caso: sin una cuenta detrás no hay a quién avisar ni cerrar. */
export const actionFits = (
  action: DecisionAction,
  { target, accountId }: { target: ModerationTarget; accountId: string | null },
): boolean =>
  action === 'sin-infraccion' ||
  (action === 'retirar' ? REMOVABLE_TARGETS.includes(target) : accountId !== null);

/** Base de la decisión (DSA art. 17.3): ley aplicable o condiciones de uso. */
export const DecisionGroundSchema = z.enum(['condiciones', 'ilegal']);
export type DecisionGround = z.infer<typeof DecisionGroundSchema>;

/**
 * Plazo para reclamar una decisión: seis meses como poco (DSA art. 20.1), que pueden ser 184 días, y
 * uno más por el cambio de hora.
 */
export const APPEAL_WINDOW_DAYS = 185;
/**
 * Lo que se guardan las pruebas de una denuncia, aunque se borre lo denunciado o la cuenta; si acabó
 * en una medida, `APPEAL_WINDOW_DAYS`. Mientras el caso espera, no caducan.
 */
export const EVIDENCE_DAYS = 30;
/** De estas denuncias (o de lo que se detectó solo), las que aún hacen falta para su caso. */
export type EvidenceHold = (refs: string[]) => Promise<Set<string>>;
export const STATEMENT_MAX = 1000;

export const DecisionRequestSchema = z
  .object({
    action: DecisionActionSchema,
    ground: DecisionGroundSchema,
    /** Motivos que lee la persona afectada: hechos y norma o condición incumplida. */
    statement: visibleText(STATEMENT_MAX, 20),
  })
  .strict();
export type DecisionRequest = z.infer<typeof DecisionRequestSchema>;

/** Motivación de una decisión tal como la ve quien la recibe o quien denunció (DSA art. 17). */
export const DecisionSchema = z
  .object({
    action: DecisionActionSchema,
    ground: DecisionGroundSchema,
    statement: z.string(),
    /** Si se usaron medios automáticos para detectar el contenido (art. 17.3.c). */
    automatedDetection: z.boolean(),
    decidedAt: IsoDateTimeSchema,
    /** Hasta cuándo se puede reclamar. */
    appealUntil: IsoDateTimeSchema,
  })
  .strict();
export type Decision = z.infer<typeof DecisionSchema>;

export const AppealStatusSchema = z.enum(['abierta', 'confirmada', 'revocada']);
export type AppealStatus = z.infer<typeof AppealStatusSchema>;

export const AppealRequestSchema = z
  .object({
    text: visibleText(STATEMENT_MAX, 10),
    /** Lo pone la app para poder repetir el envío sin que cuente dos veces. */
    id: IdSchema.optional(),
    /** La decisión que se ha leído: si ya hay otra, no se reclama a ciegas. */
    decidedAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type AppealRequest = z.infer<typeof AppealRequestSchema>;

/** Denuncia de una cuenta desde cualquier parte de LUMEN (m-trv-denunciar). */
export const AccountReportSchema = z
  .object({
    accountId: IdSchema,
    reason: ModerationReasonSchema,
    /** Bloquearla también en todo LUMEN. */
    block: z.boolean(),
  })
  .strict();
export type AccountReport = z.infer<typeof AccountReportSchema>;

/**
 * Aviso de contenido ilegal (DSA art. 16): lo puede enviar cualquiera, con o sin cuenta. Pide la
 * explicación, dónde está el contenido, quién avisa y que lo hace de buena fe.
 */
/** Lo que mide el enlace de un aviso. */
export const NOTICE_URL_MAX = 500;

const contactGiven = (field: 'name' | 'email') => ({
  message: 'Obligatorio salvo en avisos de abuso sexual infantil (art. 16.2.c)',
  path: [field],
  // También si falla otro campo: quien rellena el formulario ve de una vez todo lo que falta.
  when: ({ value }: { value: unknown }) => typeof value === 'object' && value !== null,
});

export const IllegalContentNoticeSchema = z
  .object({
    url: z.url().max(NOTICE_URL_MAX),
    explanation: visibleText(STATEMENT_MAX, 20),
    /** El aviso trata de abuso sexual infantil: solo entonces se puede avisar sin identificarse. */
    childAbuse: z.boolean(),
    name: visibleText(100, 2).nullable(),
    email: z.email().max(200).nullable(),
    goodFaith: z.literal(true),
    /** Idioma en que se le contesta. */
    language: LocaleSchema.optional(),
  })
  .strict()
  .refine((n) => n.childAbuse || n.name !== null, contactGiven('name'))
  .refine((n) => n.childAbuse || n.email !== null, contactGiven('email'));
export type IllegalContentNotice = z.infer<typeof IllegalContentNoticeSchema>;

/** Una denuncia propia y en qué quedó (m-trv-mis-denuncias). */
export const MyReportSchema = z
  .object({
    caseId: IdSchema,
    origin: ModerationOriginSchema,
    target: ModerationTargetSchema,
    reason: ModerationReasonSchema,
    reportedAt: IsoDateTimeSchema,
    /** El caso está cerrado; sin decisión, porque la cuenta denunciada ya no existe. */
    closed: z.boolean(),
    /** Sin los motivos (`statement` vacío) si quien la lee es quien denunció. */
    decision: DecisionSchema.nullable(),
    appeal: AppealStatusSchema.nullable(),
    /** Lo que contestó el equipo a la reclamación propia. */
    appealResolution: z.string().nullable(),
  })
  .strict();
export type MyReport = z.infer<typeof MyReportSchema>;

/** Una decisión sobre contenido o cuenta propios (DSA art. 17.1). */
export const MyDecisionSchema = MyReportSchema.omit({ reportedAt: true, closed: true });
export type MyDecision = z.infer<typeof MyDecisionSchema>;

export const MyModerationSchema = z
  .object({ reports: z.array(MyReportSchema), decisions: z.array(MyDecisionSchema) })
  .strict();
export type MyModeration = z.infer<typeof MyModerationSchema>;

/** Las denuncias como las lee la app: una de algo que todavía no conoce no esconde las demás. */
export const ReceivedModerationSchema = z.object({
  reports: knownOnly(MyReportSchema),
  decisions: knownOnly(MyDecisionSchema),
});

/** Lo que cada pilar sabe hacer con una decisión sobre su contenido. */
export interface ModerationEnforcer {
  /**
   * Retira (oculta a todos) el contenido; `restore` lo devuelve si se revoca la decisión. Sin
   * ellos, el contenido de ese origen no se puede retirar (los chats cifrados, por ejemplo).
   */
  remove?(target: ModerationTarget, targetId: string): Promise<void>;
  restore?(target: ModerationTarget, targetId: string): Promise<void>;
  /** Retira solo al juntar denuncias: cualquier decisión tiene que retirarlo o devolverlo. */
  readonly hidesOnReports?: boolean;
  /** Cerrar la cuenta por este contenido también lo retira: lo vendido sin enviar no sale. */
  readonly removesOnClose?: boolean;
  /** De qué cuenta es ese contenido, para llevar allí un aviso; null si no existe. */
  ownerOf?(
    target: ModerationTarget,
    targetId: string,
  ): Promise<{ accountId: string | null } | null>;
  /** Lo que ve el equipo para decidir, a partir de las denuncias del pilar (`sourceIds`). */
  evidence(target: ModerationTarget, targetId: string, sourceIds: string[]): Promise<CaseEvidence>;
  /** Una foto o un vídeo de esas pruebas, aunque ya no lo vea nadie más. */
  openEvidence?(mediaId: string): Promise<OpenedMedia>;
}

export const CaseEvidenceSchema = z
  .object({
    text: z.string().nullable(),
    /** De qué es, si el texto no lo dice: el sitio y las estrellas de una reseña. */
    about: z.string().optional(),
    mediaIds: z.array(IdSchema),
    /** Mensajes que adjuntaron quienes denunciaron, si los hay. */
    messages: z.array(z.object({ sentAt: IsoDateTimeSchema, text: z.string() }).strict()),
    /** Mensajes que LUMEN guarda y puede dar por ciertos, como el de un me gusta. */
    recorded: z
      .array(z.object({ sentAt: IsoDateTimeSchema, text: z.string() }).strict())
      .optional(),
    /** Lo que contó quien denunció, aparte del contenido denunciado. */
    told: z.array(z.string()),
    /** Pedidos sin enviar que se cancelan y se devuelven al retirarlo: no tiene vuelta atrás. */
    cancels: z.object({ orders: z.number().int(), cents: z.number().int() }).strict().optional(),
  })
  .strict();
export type CaseEvidence = z.infer<typeof CaseEvidenceSchema>;

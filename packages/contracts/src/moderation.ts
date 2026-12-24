import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import type { DatingReportReason } from './citas';
import type { ReportReason } from './messaging';
import { PillarSchema } from './pillars';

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
  'producto',
  'opinion',
  'tienda',
  'mensajes',
  'enlace',
] as const;
export const ModerationTargetSchema = z.enum(MODERATION_TARGETS);
export type ModerationTarget = z.infer<typeof ModerationTargetSchema>;
/** Lo que se puede retirar; lo demás solo admite medidas sobre la cuenta. */
export const REMOVABLE_TARGETS: readonly ModerationTarget[] = [
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'producto',
  'opinion',
  'tienda',
];

/** Motivos comunes a todos los pilares (d-trv-denunciar). Cada pilar traduce los suyos. */
export const MODERATION_REASONS = [
  'acoso',
  'suplantacion',
  'fraude',
  'sexual',
  'odio',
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

/** Base de la decisión (DSA art. 17.3): ley aplicable o condiciones de uso. */
export const DecisionGroundSchema = z.enum(['condiciones', 'ilegal']);
export type DecisionGround = z.infer<typeof DecisionGroundSchema>;

/** Plazo para reclamar una decisión (DSA art. 20.1). */
export const APPEAL_WINDOW_DAYS = 183;
export const STATEMENT_MAX = 1000;

export const DecisionRequestSchema = z
  .object({
    action: DecisionActionSchema,
    ground: DecisionGroundSchema,
    /** Motivos que lee la persona afectada: hechos y norma o condición incumplida. */
    statement: z.string().trim().min(20).max(STATEMENT_MAX),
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
  .object({ text: z.string().trim().min(10).max(STATEMENT_MAX) })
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
export const IllegalContentNoticeSchema = z
  .object({
    url: z.url().max(500),
    explanation: z.string().trim().min(20).max(STATEMENT_MAX),
    /** El aviso trata de abuso sexual infantil: solo entonces se puede avisar sin identificarse. */
    childAbuse: z.boolean(),
    name: z.string().trim().min(2).max(100).nullable(),
    email: z.email().max(200).nullable(),
    goodFaith: z.literal(true),
  })
  .strict()
  .refine((n) => n.childAbuse || (n.name !== null && n.email !== null), {
    message:
      'Nombre y correo son obligatorios salvo en avisos de abuso sexual infantil (art. 16.2.c)',
    path: ['name'],
  });
export type IllegalContentNotice = z.infer<typeof IllegalContentNoticeSchema>;

/** Una denuncia propia y en qué quedó (m-trv-mis-denuncias). */
export const MyReportSchema = z
  .object({
    caseId: IdSchema,
    origin: ModerationOriginSchema,
    target: ModerationTargetSchema,
    reason: ModerationReasonSchema,
    reportedAt: IsoDateTimeSchema,
    decision: DecisionSchema.nullable(),
    appeal: AppealStatusSchema.nullable(),
  })
  .strict();
export type MyReport = z.infer<typeof MyReportSchema>;

/** Una decisión sobre contenido o cuenta propios (DSA art. 17.1). */
export const MyDecisionSchema = MyReportSchema.omit({ reportedAt: true });
export type MyDecision = z.infer<typeof MyDecisionSchema>;

export const MyModerationSchema = z
  .object({ reports: z.array(MyReportSchema), decisions: z.array(MyDecisionSchema) })
  .strict();
export type MyModeration = z.infer<typeof MyModerationSchema>;

/** Lo que cada pilar sabe hacer con una decisión sobre su contenido. */
export interface ModerationEnforcer {
  /**
   * Retira (oculta a todos) el contenido; `restore` lo devuelve si se revoca la decisión. Sin
   * ellos, el contenido de ese origen no se puede retirar (los chats cifrados, por ejemplo).
   */
  remove?(target: ModerationTarget, targetId: string): Promise<void>;
  restore?(target: ModerationTarget, targetId: string): Promise<void>;
  /** Lo que ve el equipo para decidir, a partir de las denuncias del pilar (`sourceIds`). */
  evidence(target: ModerationTarget, targetId: string, sourceIds: string[]): Promise<CaseEvidence>;
}

export const CaseEvidenceSchema = z
  .object({
    text: z.string().nullable(),
    mediaIds: z.array(IdSchema),
    /** Mensajes que adjuntaron quienes denunciaron, si los hay. */
    messages: z.array(z.object({ sentAt: IsoDateTimeSchema, text: z.string() }).strict()),
  })
  .strict();
export type CaseEvidence = z.infer<typeof CaseEvidenceSchema>;

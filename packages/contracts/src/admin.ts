import { z } from 'zod';
import { CrashCountSchema } from './analytics';
import { IdSchema, IsoDateTimeSchema, visibleText } from './common';
import { VerificationStateSchema } from './identity';
import { PillarSchema } from './pillars';
import {
  AppealStatusSchema,
  CaseEvidenceSchema,
  DecisionActionSchema,
  DecisionGroundSchema,
  DecisionRequestSchema,
  DecisionSchema,
  DetectionSchema,
  ModerationOriginSchema,
  ModerationReasonSchema,
  ModerationTargetSchema,
  STATEMENT_MAX,
} from './moderation';

/**
 * Administración interna (TRV-11, TRV-22, SEC-21): lo que ve el personal en `apps/admin`. Nunca
 * credenciales, mensajes cifrados ni quién denunció; teléfono y correo solo con acceso aprobado.
 */

/** Funciones del personal: cada una abre solo sus colas (mínimo privilegio, SEC-21). */
export const STAFF_ROLES = [
  'operaciones',
  'moderacion',
  'verificacion',
  'soporte',
  'fraude',
  'seguridad',
] as const;
export const StaffRoleSchema = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const STAFF_PERMISSIONS = [
  'moderation',
  'kyc',
  'support',
  'fraud',
  'users',
  'access',
  'audit',
  'staff',
  'platform',
] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

/** Qué puede hacer cada función. `seguridad` aprueba accesos y lee el registro, sin colas. */
export const ROLE_PERMISSIONS: Record<StaffRole, readonly StaffPermission[]> = {
  operaciones: ['moderation', 'kyc', 'support', 'fraud', 'users', 'platform'],
  moderacion: ['moderation', 'users'],
  verificacion: ['kyc', 'users'],
  soporte: ['support', 'users'],
  fraude: ['fraud', 'users'],
  seguridad: ['access', 'audit', 'staff', 'platform'],
};

export const StaffMemberSchema = z
  .object({ id: IdSchema, name: z.string(), role: StaffRoleSchema })
  .strict();
export type StaffMember = z.infer<typeof StaffMemberSchema>;

export const StaffSessionSchema = z
  .object({ member: StaffMemberSchema, expiresAt: IsoDateTimeSchema })
  .strict();
export type StaffSession = z.infer<typeof StaffSessionSchema>;

export const StaffInviteRequestSchema = z
  .object({ name: visibleText(80, 2), role: StaffRoleSchema })
  .strict();
export type StaffInviteRequest = z.infer<typeof StaffInviteRequestSchema>;

/**
 * Doble control del personal (SEG-52). Con dos o más personas de seguridad, una invitación no
 * sirve hasta que la aprueba otra; y nadie aprueba accesos de quien invitó o le invitó, ni antes
 * de llevar estos días en el personal.
 */
export const STAFF_APPROVER_MIN_DAYS = 7;

/** Lo que devuelve invitar: el token (una sola vez) y si falta que otra persona la apruebe. */
export const StaffInviteCreatedSchema = z
  .object({ invite: z.string(), id: IdSchema, needsApproval: z.boolean() })
  .strict();
export type StaffInviteCreated = z.infer<typeof StaffInviteCreatedSchema>;

export const StaffPendingInviteSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    role: StaffRoleSchema,
    invitedBy: z.string().nullable(),
    expiresAt: IsoDateTimeSchema,
    approved: z.boolean(),
    /** Quien mira puede aprobarla: es de seguridad y no la creó. */
    canApprove: z.boolean(),
  })
  .strict();
export type StaffPendingInvite = z.infer<typeof StaffPendingInviteSchema>;

export const StaffTeamMemberSchema = StaffMemberSchema.extend({
  active: z.boolean(),
  since: IsoDateTimeSchema,
  /** Se ha apuntado cuál es su cuenta de LUMEN: no decide nada sobre ella (PER-14). */
  ownAccount: z.boolean(),
}).strict();
export type StaffTeamMember = z.infer<typeof StaffTeamMemberSchema>;

export const StaffOwnAccountSchema = z.object({ username: z.string().max(40).nullable() }).strict();
export type StaffOwnAccount = z.infer<typeof StaffOwnAccountSchema>;

export const StaffTeamSchema = z
  .object({ members: z.array(StaffTeamMemberSchema), invites: z.array(StaffPendingInviteSchema) })
  .strict();
export type StaffTeam = z.infer<typeof StaffTeamSchema>;

/** Para dar de alta una llave hace falta la invitación de un miembro de seguridad. */
export const StaffEnrollStartSchema = z.object({ invite: z.string().min(16).max(200) }).strict();
export type StaffEnrollStart = z.infer<typeof StaffEnrollStartSchema>;

/** Respuesta WebAuthn de la llave: la valida la librería, aquí solo se acota el tamaño. */
export const WebAuthnPayloadSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length < 16_384, 'Demasiado grande');

export const StaffEnrollFinishSchema = z
  .object({
    invite: z.string().min(16).max(200),
    challengeId: IdSchema,
    response: WebAuthnPayloadSchema,
  })
  .strict();
export type StaffEnrollFinish = z.infer<typeof StaffEnrollFinishSchema>;
export const StaffLoginFinishSchema = z
  .object({ challengeId: IdSchema, response: WebAuthnPayloadSchema })
  .strict();
export type StaffLoginFinish = z.infer<typeof StaffLoginFinishSchema>;

/** Cuántas llaves puede tener una persona: la de diario, la de reserva y una de cambio. */
export const STAFF_KEYS_MAX = 3;

/** Una llave propia, para reconocerla al retirarla. */
export const StaffKeySchema = z
  .object({
    id: z.string(),
    createdAt: IsoDateTimeSchema,
    lastUsedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type StaffKey = z.infer<typeof StaffKeySchema>;
/** Retirar una llave propia, tocando una de las registradas. */
export const StaffKeyRemoveSchema = StaffLoginFinishSchema.extend({
  id: z.string().min(1).max(1_400),
}).strict();
export type StaffKeyRemove = z.infer<typeof StaffKeyRemoveSchema>;

/** Reto WebAuthn para la llave: se devuelve tal cual al navegador. */
export const WebAuthnChallengeSchema = z
  .object({ challengeId: IdSchema, options: z.record(z.string(), z.unknown()) })
  .strict();
export type WebAuthnChallenge = z.infer<typeof WebAuthnChallengeSchema>;

export const StaffLoginResultSchema = z
  .object({ token: z.string(), session: StaffSessionSchema })
  .strict();
export type StaffLoginResult = z.infer<typeof StaffLoginResultSchema>;

/**
 * Acceso temporal a los datos de una persona (SEC-21). `caso` se concede solo si hay un caso
 * abierto que lo justifica; `contacto` (teléfono y correo) necesita que lo apruebe seguridad.
 */
export const AccessScopeSchema = z.enum(['caso', 'contacto']);
export type AccessScope = z.infer<typeof AccessScopeSchema>;

export const AccessRequestSchema = z
  .object({
    accountId: IdSchema,
    scope: AccessScopeSchema,
    caseRef: z.string().trim().min(1).max(40),
    justification: visibleText(500, 10),
  })
  .strict();
export type AccessRequest = z.infer<typeof AccessRequestSchema>;

export const AccessGrantSchema = z
  .object({
    id: IdSchema,
    staff: StaffMemberSchema,
    accountId: IdSchema,
    scope: AccessScopeSchema,
    caseRef: z.string(),
    justification: z.string(),
    status: z.enum(['pendiente', 'activo', 'rechazado', 'caducado']),
    approvedBy: StaffMemberSchema.nullable(),
    expiresAt: IsoDateTimeSchema.nullable(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type AccessGrant = z.infer<typeof AccessGrantSchema>;

/** Una petición por aprobar, con la persona de quien se piden los datos. */
export const PendingGrantSchema = AccessGrantSchema.extend({ username: z.string().nullable() });
export type PendingGrant = z.infer<typeof PendingGrantSchema>;

export const AccessGrantListSchema = z
  .object({ pending: z.array(PendingGrantSchema), mine: z.array(AccessGrantSchema) })
  .strict();
export type AccessGrantList = z.infer<typeof AccessGrantListSchema>;

/** Registro de accesos (d-adm-accesos): una línea por cada acción del personal. */
export const AuditEntrySchema = z
  .object({
    seq: z.number().int(),
    at: IsoDateTimeSchema,
    staff: StaffMemberSchema.nullable(),
    action: z.string(),
    /** Persona afectada, seudonimizada en el registro. */
    subject: z.string().nullable(),
    caseRef: z.string().nullable(),
    approvedBy: z.string().nullable(),
  })
  .strict();
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const AuditPageSchema = z
  .object({
    entries: z.array(AuditEntrySchema),
    /** Para pedir las anteriores: `before`; `null` si no hay más en esos días. */
    next: z.number().int().nullable(),
    intact: z.boolean(),
  })
  .strict();
export type AuditPage = z.infer<typeof AuditPageSchema>;

/** Colas de trabajo (d-adm-resumen): objetivo de respuesta de cada una. */
export const QUEUES = ['kyc', 'moderation', 'fraud', 'support'] as const;
export type QueueName = (typeof QUEUES)[number];
export const QUEUE_TARGET_MINUTES: Record<QueueName, number> = {
  kyc: 30,
  moderation: 24 * 60,
  fraud: 15,
  support: 4 * 60,
};

/** Por qué se pone un pilar en pausa: lo lee el resto del personal. */
export const PillarPauseSchema = z.object({ reason: visibleText(200, 5) }).strict();
export type PillarPause = z.infer<typeof PillarPauseSchema>;

/** Un pilar en este servidor: si está compilado y, si alguien lo ha puesto en pausa, quién y por qué. */
export const PillarStatusSchema = z
  .object({
    pillar: PillarSchema,
    compiled: z.boolean(),
    paused: z
      .object({ by: z.string(), reason: z.string(), since: IsoDateTimeSchema })
      .strict()
      .nullable(),
  })
  .strict();
export type PillarStatus = z.infer<typeof PillarStatusSchema>;

/** Algo que el servidor hace cada poco: cuándo salió bien y cuándo falló por última vez. */
const OutcomeSchema = z
  .object({
    name: z.string(),
    okAt: IsoDateTimeSchema.nullable(),
    failedAt: IsoDateTimeSchema.nullable(),
    failing: z.boolean(),
    /** Lo que tardó la última vez que salió bien; nulo si no se mide. */
    ms: z.number().int().min(0).nullable(),
  })
  .strict();
export type Outcome = z.infer<typeof OutcomeSchema>;

/** Qué va y qué no en el servidor, para mirarlo antes que nada en una avería. */
export const ServiceStatusSchema = z
  .object({
    version: z.string(),
    startedAt: IsoDateTimeSchema,
    /** `bytes` es nulo en la que no contesta. */
    databases: z.array(
      z.object({ name: z.string(), bytes: z.number().int().min(0).nullable() }).strict(),
    ),
    /** Lo que cabe entre todas, si el alojamiento pone un tope. */
    databaseLimit: z.number().int().positive().nullable(),
    tasks: z.array(OutcomeSchema),
    /** Correo y SMS; vacío si van al buzón simulado. */
    messages: z.array(OutcomeSchema),
    /** Fallos de la app de los últimos 7 días. */
    crashes: z.array(CrashCountSchema),
  })
  .strict();
export type ServiceStatus = z.infer<typeof ServiceStatusSchema>;

export const QueueStatsSchema = z
  .object({
    queue: z.enum(QUEUES),
    pending: z.number().int().min(0),
    /** Antigüedad del pendiente más antiguo, en minutos. */
    oldestMinutes: z.number().int().min(0).nullable(),
    targetMinutes: z.number().int(),
    /** `null` si la cola aún no existe (Banco y soporte llegan en sus tareas). */
    available: z.boolean(),
  })
  .strict();
export type QueueStats = z.infer<typeof QueueStatsSchema>;

export const ModerationCaseSchema = z
  .object({
    id: IdSchema,
    ref: z.string(),
    origin: ModerationOriginSchema,
    target: ModerationTargetSchema,
    reason: ModerationReasonSchema,
    detection: DetectionSchema,
    urgent: z.boolean(),
    status: z.enum(['abierto', 'resuelto']),
    reports: z.number().int().min(0),
    accountId: IdSchema.nullable(),
    openedAt: IsoDateTimeSchema,
  })
  .strict();
export type ModerationCase = z.infer<typeof ModerationCaseSchema>;

/** Número de un caso (M-12, S-3) sin su letra. */
export const CaseNumberSchema = z
  .object({ n: z.coerce.number().int().min(1).max(2_147_483_647) })
  .strict();
export type CaseNumber = z.infer<typeof CaseNumberSchema>;

/** Un caso en la cola: `mine`, si quien mira lo puede decidir. */
export const QueuedCaseSchema = ModerationCaseSchema.extend({ mine: z.boolean() });
export type QueuedCase = z.infer<typeof QueuedCaseSchema>;

/** Un caso ya decidido: qué se decidió, cuándo y quién. */
export const ResolvedCaseSchema = ModerationCaseSchema.extend({
  action: DecisionActionSchema,
  decidedAt: IsoDateTimeSchema,
  by: z.array(z.string()),
});
export type ResolvedCase = z.infer<typeof ResolvedCaseSchema>;

/** La cola que se enseña y cuántos casos esperan en total. */
export const ModerationQueueSchema = z
  .object({
    cases: z.array(QueuedCaseSchema),
    total: z.number().int().min(0),
    /** Para pedir la página siguiente; `null` si no hay más. */
    next: z.string().nullable(),
  })
  .strict();
export type ModerationQueue = z.infer<typeof ModerationQueueSchema>;

export const ModerationQueueQuerySchema = z
  .object({
    origin: ModerationOriginSchema.optional(),
    /** El `next` de la página anterior. */
    after: z.string().max(80).optional(),
  })
  .strict();
export type ModerationQueueQuery = z.infer<typeof ModerationQueueQuerySchema>;

/** De cuándo a cuándo va el informe de transparencia. */
export const TransparencyPeriodSchema = z
  .object({ from: IsoDateTimeSchema, to: IsoDateTimeSchema })
  .strict()
  // Al revés saldría todo a cero, como un informe bueno.
  .refine(({ from, to }) => Date.parse(from) < Date.parse(to));
export type TransparencyPeriod = z.infer<typeof TransparencyPeriodSchema>;

export const AuditQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(90).default(7),
    /** Parte del nombre del miembro, de la acción o del número de caso, o el identificador de una cuenta. */
    text: z.string().trim().max(60).optional(),
    before: z.coerce.number().int().positive().optional(),
  })
  .strict();
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

/** Una reclamación por resolver, con la fecha en que se presentó. */
export const OpenAppealSchema = z
  .object({
    id: IdSchema,
    case: ModerationCaseSchema,
    createdAt: IsoDateTimeSchema,
    /** La puede resolver quien mira: ni decidió lo reclamado ni le afecta. */
    mine: z.boolean(),
  })
  .strict();
export type OpenAppeal = z.infer<typeof OpenAppealSchema>;

export const StaffDecisionSchema = DecisionSchema.extend({
  id: IdSchema,
  staffId: IdSchema,
  /** Segunda persona, si la decisión la necesitó. */
  approvedBy: IdSchema.nullable(),
});

/** Una decisión que espera a otra persona (SEG-56): cerrar una cuenta o aprobar una identidad. */
export const StaffProposalSchema = z
  .object({
    id: IdSchema,
    by: StaffMemberSchema,
    /** La decisión de un cierre; de una verificación solo se propone aprobarla. */
    decision: DecisionRequestSchema.nullable(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type StaffProposal = z.infer<typeof StaffProposalSchema>;

export const ProposalAnswerSchema = z.object({ id: IdSchema, approve: z.boolean() }).strict();
export type ProposalAnswer = z.infer<typeof ProposalAnswerSchema>;

/** Lo que había en el caso al decidir (`revision`): si ha llegado algo más, no se decide sin leerlo. */
const seen = z.number().int().min(0);
export const CaseDecisionSchema = DecisionRequestSchema.extend({ seen });
export type CaseDecision = z.infer<typeof CaseDecisionSchema>;
export const ClosingAnswerSchema = ProposalAnswerSchema.extend({ seen });
export type ClosingAnswer = z.infer<typeof ClosingAnswerSchema>;

/** Si la decisión grave de un caso o una verificación la toman dos, y la que espera respuesta. */
export const SecondPersonSchema = z
  .object({ needed: z.boolean(), proposal: StaffProposalSchema.nullable() })
  .strict();
export type SecondPerson = z.infer<typeof SecondPersonSchema>;

export const StaffAppealSchema = z
  .object({
    id: IdSchema,
    caseId: IdSchema,
    /** La decisión reclamada, que puede no ser la última. */
    decisionId: IdSchema,
    /** Si reclama la persona afectada o quien denunció. */
    by: z.enum(['afectada', 'denunciante']),
    text: z.string(),
    status: AppealStatusSchema,
    resolution: z.string().nullable(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type StaffAppeal = z.infer<typeof StaffAppealSchema>;

/** Dirección del contenido al que se refiere un aviso, encontrada por el equipo. */
export const NoticeContentSchema = z.object({ url: z.url().max(500) }).strict();
export type NoticeContent = z.infer<typeof NoticeContentSchema>;

export const CaseDetailSchema = z
  .object({
    case: ModerationCaseSchema,
    evidence: CaseEvidenceSchema,
    /** Avisos de contenido ilegal que tratan de esto (DSA art. 16), con el número que se les dio. */
    notices: z.array(
      z.object({ ref: z.string(), url: z.string(), explanation: z.string() }).strict(),
    ),
    /** Cuántas personas dan cada motivo. */
    reasons: z.array(
      z.object({ reason: ModerationReasonSchema, reports: z.number().int().min(1) }).strict(),
    ),
    decisions: z.array(StaffDecisionSchema),
    appeals: z.array(StaffAppealSchema),
    /** Sube con cada denuncia o aviso que se suma: se manda de vuelta al decidir. */
    revision: z.number().int(),
    /**
     * Medidas sobre lo mismo que ponen otros casos. Decidir en este no las quita, salvo las de los que
     * se reabrieron y se unieron a él (`joined`).
     */
    elsewhere: z.array(
      z
        .object({
          id: IdSchema,
          ref: z.string(),
          action: DecisionActionSchema,
          joined: z.boolean(),
        })
        .strict(),
    ),
    /** Casos ya cerrados sobre lo mismo: cuántos, cuántos sin medida y si repite quien denuncia. */
    previous: z
      .object({ cases: z.number().int(), dismissed: z.number().int(), sameReporter: z.boolean() })
      .strict(),
    /** Lo que decía al denunciarlo, si ya no dice lo mismo. */
    changedFrom: z.array(z.string()),
  })
  .strict();
export type CaseDetail = z.infer<typeof CaseDetailSchema>;
/** Lo que ve el panel: además, si quien mira lo puede decidir y si cerrar necesita a otra persona. */
export const StaffCaseSchema = CaseDetailSchema.extend({
  /** Nombre de usuario de la cuenta afectada, si la hay. */
  username: z.string().nullable(),
  /** Cómo está ahora su verificación: en un caso de «menor» es de lo que se trata. */
  verification: VerificationStateSchema.nullable(),
  mine: z.boolean(),
  secondPerson: SecondPersonSchema,
  /** Quienes decidieron o aprobaron algo en el caso, para poner nombre a sus decisiones. */
  deciders: z.array(StaffMemberSchema),
});
export type StaffCase = z.infer<typeof StaffCaseSchema>;

export const AppealResolutionSchema = z
  .object({
    outcome: z.enum(['confirmada', 'revocada']),
    resolution: visibleText(STATEMENT_MAX, 20),
  })
  .strict();
export type AppealResolution = z.infer<typeof AppealResolutionSchema>;

/** Informe de transparencia (DSA art. 15 y 24) de un periodo. */
export const TransparencyReportSchema = z
  .object({
    from: IsoDateTimeSchema,
    to: IsoDateTimeSchema,
    casesByReason: z.partialRecord(ModerationReasonSchema, z.number().int()),
    casesByDetection: z.partialRecord(DetectionSchema, z.number().int()),
    decisionsByAction: z.partialRecord(DecisionActionSchema, z.number().int()),
    decisionsByGround: z.partialRecord(DecisionGroundSchema, z.number().int()),
    /** Mediana de horas entre la apertura y la decisión. */
    medianHoursToDecision: z.number().nullable(),
    appeals: z.partialRecord(AppealStatusSchema, z.number().int()),
  })
  .strict();
export type TransparencyReport = z.infer<typeof TransparencyReportSchema>;

/** Persona vista desde el panel (d-adm-usuarios): sin teléfono, correo ni mensajes. */
export const StaffAccountSchema = z
  .object({
    id: IdSchema,
    username: z.string().nullable(),
    status: z.enum(['activa', 'congelada', 'restringida', 'cerrada']),
    verification: VerificationStateSchema,
    createdAt: IsoDateTimeSchema,
    /** Cuántas personas la han denunciado; null si quien mira no es de moderación. */
    reports: z.number().int().min(0).nullable(),
    /** Hay una medida de moderación en vigor, sobre la cuenta o sobre algo suyo. */
    measured: z.boolean(),
  })
  .strict();
export type StaffAccount = z.infer<typeof StaffAccountSchema>;

/** Lo más que devuelve una búsqueda de cuentas. */
export const ACCOUNTS_PAGE = 50;
export const AccountFilterSchema = z.enum(['todos', 'verificados', 'restringidos']);
export type AccountFilter = z.infer<typeof AccountFilterSchema>;

export const AccountSearchSchema = z
  .object({
    q: z.string().trim().max(60).default(''),
    filter: AccountFilterSchema.default('todos'),
  })
  .strict();

/** Ficha (d-adm-usuario): historia de la cuenta en moderación y verificación. */
export const AccountEventSchema = z
  .object({
    at: IsoDateTimeSchema,
    kind: z.enum(['denuncia', 'decision', 'verificacion']),
    origin: ModerationOriginSchema,
    /** Número del caso, si el suceso es de uno. */
    caseRef: z.string().nullable(),
    /** Motivo de la denuncia, acción decidida o resultado de la verificación. */
    detail: z.string(),
    /** Quién decidió, y quién lo aprobó si hizo falta. */
    by: z.array(z.string()),
  })
  .strict();
export type AccountEvent = z.infer<typeof AccountEventSchema>;

export const AccountContactSchema = z
  .object({ phone: z.string().nullable(), email: z.string().nullable() })
  .strict();
export type AccountContact = z.infer<typeof AccountContactSchema>;

export const AccountDetailSchema = z
  .object({
    account: StaffAccountSchema,
    /** Las denuncias y las decisiones, solo para moderación. */
    events: z.array(AccountEventSchema),
    /** También solo para moderación. Casos abiertos: desde uno de ellos se restringe o se cierra la cuenta, con sus motivos. */
    openCases: z.array(ModerationCaseSchema),
    /** Solo con un acceso `contacto` aprobado y vigente. */
    contact: AccountContactSchema.nullable(),
    /** Se cerró por estafa y su dinero espera a que soporte apruebe que lo saque. */
    fundsHeld: z.boolean(),
  })
  .strict();
export type AccountDetail = z.infer<typeof AccountDetailSchema>;

/** Verificación de identidad en revisión manual (d-adm-kyc). Las imágenes las sirve el proveedor. */
export const KycChecksSchema = z
  .object({
    documentAuthentic: z.boolean(),
    adult: z.boolean(),
    faceMatch: z.number().min(0).max(1),
    noDuplicates: z.boolean(),
  })
  .strict();
export type KycChecks = z.infer<typeof KycChecksSchema>;

/** Parecido entre el selfie y el documento a partir del que se da por bueno. */
export const FACE_MATCH_OK = 0.9;
/** Nada que revisar: la aprueba una persona sola (SEG-56). */
export const kycClear = (checks: KycChecks) =>
  checks.documentAuthentic &&
  checks.adult &&
  checks.noDuplicates &&
  checks.faceMatch >= FACE_MATCH_OK;

export const KycReviewSchema = z
  .object({
    sessionId: z.string(),
    accountId: IdSchema,
    username: z.string().nullable(),
    checks: KycChecksSchema,
    createdAt: IsoDateTimeSchema,
    /** Es de alguien que quiere recuperar la cuenta sin poder entrar (NUC-14). */
    recovery: z.boolean(),
  })
  .strict();
export type KycReview = z.infer<typeof KycReviewSchema>;
export const StaffKycReviewSchema = KycReviewSchema.extend({ secondPerson: SecondPersonSchema });
export type StaffKycReview = z.infer<typeof StaffKycReviewSchema>;

/** Número de una verificación en revisión: K- y el final de su sesión. */
export const kycRef = (sessionId: string) => `K-${sessionId.slice(-6).toUpperCase()}`;

export const KycDecisionSchema = z
  .object({ outcome: z.enum(['aprobar', 'nuevas-fotos', 'rechazar']) })
  .strict();
export type KycDecision = z.infer<typeof KycDecisionSchema>;

/** Minutos sin usar el panel tras los que se cierra su sesión. */
export const STAFF_IDLE_MINUTES = 30;

import type {
  AppealStatus,
  DecisionAction,
  DecisionGround,
  Detection,
  Locale,
  ModerationOrigin,
  ModerationReason,
  ModerationTarget,
} from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgSchema,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

/**
 * Esquema de la moderación. No guarda contenido de los pilares, solo a qué apunta cada caso; la
 * excepción es `reports.quote`.
 */
export const moderation = pgSchema('moderation');

const CASE_STATUSES = ['abierto', 'resuelto'] as const;
const APPEAL_STATUSES = ['abierta', 'confirmada', 'revocada'] as const satisfies AppealStatus[];
/** Una corrección a mano con un estado mal escrito no debe dejar un caso fuera de las colas. */
const oneOf = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * Un caso por contenido o cuenta denunciados. Mientras está abierto, las denuncias nuevas sobre lo
 * mismo se suman a él en vez de abrir otro.
 */
export const cases = moderation.table(
  'cases',
  {
    id: uuid('id').primaryKey(),
    /** Número corto para hablar del caso: M-<seq>. */
    seq: serial('seq').notNull(),
    origin: text('origin').$type<ModerationOrigin>().notNull(),
    target: text('target').$type<ModerationTarget>().notNull(),
    targetId: uuid('target_id').notNull(),
    /** Cuenta afectada por la decisión; no hay en un aviso de un enlace aún sin identificar. */
    accountId: uuid('account_id'),
    reason: text('reason').$type<ModerationReason>().notNull(),
    detection: text('detection').$type<Detection>().notNull(),
    /** 1 = urgente (menores o la revisión automática coincide con la denuncia). */
    priority: integer('priority').notNull().default(0),
    status: text('status', { enum: CASE_STATUSES }).notNull().default('abierto'),
    openedAt: ts('opened_at').notNull(),
    closedAt: ts('closed_at'),
    /** Un cierre de cuenta espera a otra persona: hasta entonces no se decide otra cosa (SEG-56). */
    heldAt: ts('held_at'),
    /** La `revision` que tenía al proponerlo: si ha subido, hay algo que nadie ha leído. */
    heldRevision: integer('held_revision'),
    /** Sube con cada denuncia que se suma y al volver a la cola, para no decidir sin haberlo leído. */
    revision: integer('revision').notNull().default(0),
    /**
     * Al reabrirlo ya había otro caso abierto de lo mismo: lo que se decida en ese desde entonces
     * sustituye a lo decidido en este.
     */
    joinedTo: uuid('joined_to'),
    joinedAt: ts('joined_at'),
  },
  (t) => [
    uniqueIndex('cases_open_once')
      .on(t.origin, t.target, t.targetId)
      .where(sql`${t.status} = 'abierto'`),
    // En el orden exacto de la cola (`QUEUE_ORDER` en cases.ts).
    index('cases_queue')
      .on(t.priority.desc(), sql`(${t.target} = 'enlace')`, t.openedAt, t.id)
      .where(sql`${t.status} = 'abierto'`),
    index('cases_opened').on(t.openedAt),
    index('cases_account').on(t.accountId),
    oneOf('cases_status_known', t.status, CASE_STATUSES),
  ],
);

/**
 * Quién denunció qué, una vez por persona y caso. Quien denuncia es anónimo para el equipo: el
 * panel solo ve el recuento.
 */
export const reports = moderation.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    /** Vacío en los avisos de la DSA de personas sin cuenta. */
    reporterId: uuid('reporter_id'),
    reason: text('reason').$type<ModerationReason>().notNull(),
    /** Denuncia original en el pilar, para que el pilar enseñe sus pruebas. */
    sourceId: uuid('source_id'),
    /** Lo que decía al denunciarlo, si quien lo escribió lo puede cambiar después sin dejar rastro. */
    quote: text('quote'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('reports_once').on(t.caseId, t.reporterId),
    index('reports_reporter').on(t.reporterId),
  ],
);

/** Avisos de contenido ilegal (DSA art. 16). Nombre y correo sirven solo para responder. */
export const notices = moderation.table(
  'notices',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    explanation: text('explanation').notNull(),
    name: text('name'),
    email: text('email'),
    language: text('language').$type<Locale>(),
    /** El número que se le dio a quien avisa: sigue siendo el suyo aunque el aviso pase a otro caso. */
    ref: integer('ref'),
    /** Última vez que se le escribió con una decisión. */
    answeredAt: ts('answered_at'),
    /** Se le está escribiendo; si pasa mucho rato, el servidor se paró a medias y se repite. */
    answeringAt: ts('answering_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('notices_case').on(t.caseId)],
);

/** Decisiones con su motivación (DSA art. 17). La última de cada caso es la que vale. */
export const decisions = moderation.table(
  'decisions',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    action: text('action').$type<DecisionAction>().notNull(),
    ground: text('ground').$type<DecisionGround>().notNull(),
    statement: text('statement').notNull(),
    automatedDetection: boolean('automated_detection').notNull(),
    staffId: uuid('staff_id').notNull(),
    /** Segunda persona, si hizo falta (SEG-56): tampoco resuelve la reclamación. */
    approvedBy: uuid('approved_by'),
    decidedAt: ts('decided_at').notNull(),
  },
  (t) => [index('decisions_case').on(t.caseId, t.decidedAt)],
);

/**
 * Fotos y vídeos publicados que la revisión automática mira una sola vez (TRV-07). Guarda cuál y de
 * quién, nunca la imagen.
 */
export const mediaChecks = moderation.table(
  'media_checks',
  {
    mediaId: uuid('media_id').primaryKey(),
    origin: text('origin').$type<ModerationOrigin>().notNull(),
    target: text('target').$type<ModerationTarget>().notNull(),
    targetId: uuid('target_id').notNull(),
    accountId: uuid('account_id'),
    attempts: integer('attempts').notNull().default(0),
    /** Vacío mientras espera. */
    checkedAt: ts('checked_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('media_checks_waiting')
      .on(t.createdAt)
      .where(sql`${t.checkedAt} is null`),
    index('media_checks_account').on(t.accountId),
  ],
);

/** Reclamaciones internas (DSA art. 20). Las resuelve otra persona del equipo. */
export const appeals = moderation.table(
  'appeals',
  {
    id: uuid('id').primaryKey(),
    decisionId: uuid('decision_id')
      .notNull()
      .references(() => decisions.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull(),
    text: text('text').notNull(),
    status: text('status').$type<AppealStatus>().notNull().default('abierta'),
    resolution: text('resolution'),
    resolvedBy: uuid('resolved_by'),
    createdAt: ts('created_at').notNull(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [
    uniqueIndex('appeals_once').on(t.decisionId, t.accountId),
    index('appeals_queue').on(t.status, t.createdAt),
    oneOf('appeals_status_known', t.status, APPEAL_STATUSES),
  ],
);

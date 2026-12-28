import type { AccessScope, DecisionRequest, Pillar, StaffRole } from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Esquema del personal, aparte de las cuentas de usuario (SEC-21). */
export const staff = pgSchema('staff');

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Uint8Array<ArrayBuffer> }>({
  dataType: () => 'bytea',
});

export const members = staff.table('members', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role').$type<StaffRole>().notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull(),
  /** Quién le invitó: ninguno de los dos aprueba los accesos del otro (SEG-52). */
  invitedBy: uuid('invited_by'),
  /** Su cuenta de LUMEN, seudonimizada como en el registro: no decide nada sobre ella (PER-14). */
  ownAccount: text('own_account'),
});

/** Invitaciones de un solo uso para dar de alta una llave. Solo se guarda su huella. */
export const invites = staff.table('invites', {
  digest: text('digest').primaryKey(),
  name: text('name').notNull(),
  role: text('role').$type<StaffRole>().notNull(),
  createdBy: uuid('created_by'),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  /** Para nombrarla al aprobarla; la huella no sale del servidor. */
  id: uuid('id'),
  /** Segunda persona de seguridad que la ha aprobado (SEG-52). */
  approvedBy: uuid('approved_by'),
  /** Miembro que ya existe y suma otra llave suya; vacío si da de alta a alguien nuevo. */
  memberId: uuid('member_id').references(() => members.id),
});

/** Llaves físicas: ligadas a un aparato, sin copia en la nube (se comprueba al darlas de alta). */
export const securityKeys = staff.table('security_keys', {
  id: text('id').primaryKey(),
  memberId: uuid('member_id')
    .notNull()
    .references(() => members.id),
  publicKey: bytea('public_key').notNull(),
  counter: integer('counter').notNull(),
  transports: text('transports')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: ts('created_at').notNull(),
  lastUsedAt: ts('last_used_at'),
});

export const challenges = staff.table('challenges', {
  id: uuid('id').primaryKey(),
  kind: text('kind', { enum: ['enroll', 'login'] }).notNull(),
  /** Huella de la invitación en un alta. */
  invite: text('invite'),
  challenge: text('challenge').notNull(),
  expiresAt: ts('expires_at').notNull(),
});

/** Sesiones cortas del panel: 8 horas como mucho y 30 minutos sin uso. */
export const sessions = staff.table('sessions', {
  digest: text('digest').primaryKey(),
  memberId: uuid('member_id')
    .notNull()
    .references(() => members.id),
  createdAt: ts('created_at').notNull(),
  expiresAt: ts('expires_at').notNull(),
  lastSeenAt: ts('last_seen_at').notNull(),
  revokedAt: ts('revoked_at'),
});

/** Pilares en pausa por una incidencia (TRV-18): mientras hay fila, ese pilar no responde. */
export const pauses = staff.table('pauses', {
  pillar: text('pillar').$type<Pillar>().primaryKey(),
  memberId: uuid('member_id')
    .notNull()
    .references(() => members.id),
  reason: text('reason').notNull(),
  createdAt: ts('created_at').notNull(),
});

/** Accesos temporales a los datos de una persona, con su caso y su justificación (SEC-21). */
export const grants = staff.table(
  'grants',
  {
    id: uuid('id').primaryKey(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => members.id),
    accountId: uuid('account_id').notNull(),
    scope: text('scope').$type<AccessScope>().notNull(),
    caseRef: text('case_ref').notNull(),
    justification: text('justification').notNull(),
    status: text('status', { enum: ['pendiente', 'activo', 'rechazado'] }).notNull(),
    approvedBy: uuid('approved_by').references(() => members.id),
    expiresAt: ts('expires_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('grants_member').on(t.memberId, t.accountId), index('grants_status').on(t.status)],
);

/** Decisiones que esperan a una segunda persona (SEG-56). */
export const proposals = staff.table(
  'proposals',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind', { enum: ['cierre', 'kyc'] }).notNull(),
    /** El caso o la verificación. */
    targetId: text('target_id').notNull(),
    accountId: uuid('account_id').notNull(),
    /** La decisión completa de un cierre; una verificación solo se propone aprobar. */
    decision: jsonb('decision').$type<DecisionRequest>(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => members.id),
    status: text('status', { enum: ['pendiente', 'aprobada', 'rechazada'] })
      .notNull()
      .default('pendiente'),
    answeredBy: uuid('answered_by').references(() => members.id),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('proposals_once')
      .on(t.kind, t.targetId)
      .where(sql`${t.status} = 'pendiente'`),
    index('proposals_account').on(t.accountId),
  ],
);

/**
 * Registro inmutable de cada acción del personal (d-adm-accesos). Cada línea firma la anterior
 * con una clave que el personal no tiene; la base de datos rechaza cambiarlas o borrarlas.
 */
export const audit = staff.table(
  'audit',
  {
    seq: bigserial('seq', { mode: 'number' }).primaryKey(),
    at: ts('at').notNull(),
    memberId: uuid('member_id').references(() => members.id),
    action: text('action').notNull(),
    /** Persona afectada, seudonimizada. */
    subject: text('subject'),
    caseRef: text('case_ref'),
    approvedBy: text('approved_by'),
    mac: text('mac').notNull(),
    /** Seudónimos de quienes salieron en una búsqueda. */
    listed: text('listed').array(),
  },
  (t) => [index('audit_subject').on(t.subject), index('audit_at').on(t.at)],
);

/**
 * La última comprobación entera del registro: así un reinicio sigue desde ahí en vez de volver a
 * leerlo todo (GRA-03). Una sola fila, firmada como el registro: cambiarla a mano no sirve de nada.
 */
export const auditCheck = staff.table('audit_check', {
  id: integer('id').primaryKey().default(1),
  seq: bigint('seq', { mode: 'number' }).notNull(),
  mac: text('mac').notNull(),
  at: ts('at').notNull(),
  signature: text('signature').notNull(),
});

/** Averías que siguen sin arreglar. Solo sirven para enseñarlas en «Estado del servicio». */
export const outages = staff.table('outages', {
  name: text('name').primaryKey(),
  since: ts('since').notNull(),
});

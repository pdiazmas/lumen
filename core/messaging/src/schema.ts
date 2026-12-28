import {
  type AnyPgColumn,
  bigint,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Esquema de la mensajería, en su base de datos separada (NFR-08, SEC-20). Solo hay claves públicas
 * y sobres cifrados: nada que permita leer un mensaje (SEC-18).
 */
export const messaging = pgSchema('messaging');

const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Uint8Array<ArrayBuffer> }>({
  dataType: () => 'bytea',
});
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const devices = messaging.table(
  'devices',
  {
    accountId: uuid('account_id').notNull(),
    deviceId: integer('device_id').notNull(),
    /** Sesión de identidad del dispositivo: al cerrarla, el dispositivo deja de recibir. */
    sessionId: uuid('session_id').notNull().unique(),
    /** Curve25519 de identidad y Ed25519 de firma de la cuenta Olm del dispositivo. */
    identityKey: bytea('identity_key').notNull(),
    signingKey: bytea('signing_key').notNull(),
    fallbackKeyId: text('fallback_key_id').notNull(),
    fallbackKey: bytea('fallback_key').notNull(),
    fallbackKeySignature: bytea('fallback_key_signature').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.deviceId] })],
);

/** Las claves y los sobres de un dispositivo se borran con él. */
const ofDevice = (accountId: AnyPgColumn, deviceId: AnyPgColumn) =>
  foreignKey({
    columns: [accountId, deviceId],
    foreignColumns: [devices.accountId, devices.deviceId],
  }).onDelete('cascade');

/** Claves de un solo uso: cada una abre una sesión y se borra al entregarla. */
export const oneTimeKeys = messaging.table(
  'one_time_keys',
  {
    accountId: uuid('account_id').notNull(),
    deviceId: integer('device_id').notNull(),
    keyId: text('key_id').notNull(),
    publicKey: bytea('public_key').notNull(),
    signature: bytea('signature').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.deviceId, t.keyId] }),
    ofDevice(t.accountId, t.deviceId),
  ],
);

/** Sobres pendientes de entrega. Se borran al confirmar la recepción. */
export const envelopes = messaging.table(
  'envelopes',
  {
    id: uuid('id').primaryKey(),
    recipientId: uuid('recipient_id').notNull(),
    recipientDeviceId: integer('recipient_device_id').notNull(),
    senderId: uuid('sender_id').notNull(),
    senderDeviceId: integer('sender_device_id').notNull(),
    type: text('type', { enum: ['prekey', 'message'] }).notNull(),
    body: bytea('body').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('envelopes_inbox').on(t.recipientId, t.recipientDeviceId, t.id),
    index('envelopes_created').on(t.createdAt),
    index('envelopes_sender').on(t.senderId),
    index('envelopes_waiting').on(t.recipientId, t.recipientDeviceId, t.senderId, t.id),
    ofDevice(t.recipientId, t.recipientDeviceId),
  ],
);

/** Copia cifrada en el dispositivo: aquí solo dónde está y cuánto ocupa (MSG-28). */
export const backups = messaging.table('backups', {
  accountId: uuid('account_id').primaryKey(),
  objectKey: text('object_key').notNull(),
  size: bigint('size', { mode: 'number' }).notNull(),
  updatedAt: ts('updated_at').notNull(),
});

/**
 * Archivos de copias que sobran o que aún no constan en `backups`: subidos a medias, o sustituidos. Se
 * apuntan antes de subir, para que un corte no deje ninguno sin dueño (SRV-08).
 */
export const looseBackups = messaging.table(
  'loose_backups',
  { objectKey: text('object_key').primaryKey(), createdAt: ts('created_at').notNull() },
  (t) => [index('loose_backups_created').on(t.createdAt)],
);

/** Adjuntos cifrados en el móvil (MSG-09). Quien los descarga solo necesita el id; la clave va en el mensaje. */
export const attachments = messaging.table(
  'attachments',
  {
    id: uuid('id').primaryKey(),
    uploaderId: uuid('uploader_id').notNull(),
    objectKey: text('object_key').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('attachments_created').on(t.createdAt),
    index('attachments_uploader').on(t.uploaderId),
  ],
);

/**
 * Denuncias desde el chat (MSG-40). La prueba es el texto que quien denuncia decide compartir: el
 * servidor sigue sin poder leer ningún chat. Las revisa moderación (TRV-07).
 */
export const reports = messaging.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    /** Vacío si esa persona borró su cuenta: las pruebas duran lo que haga falta al caso. */
    reporterId: uuid('reporter_id'),
    reportedId: uuid('reported_id'),
    reason: text('reason').notNull(),
    evidence: jsonb('evidence').$type<{ sentAt: string; text: string }[]>().notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('reports_reported').on(t.reportedId, t.createdAt),
    index('reports_reporter').on(t.reporterId),
  ],
);

/**
 * Llamadas (MSG-17, MSG-18): solo la sala y quién la creó, para dar pases de entrada. Quién habla
 * con quién lo sabe solo el servidor de medios mientras dura; se borran a las 24 horas.
 */
export const calls = messaging.table(
  'calls',
  {
    id: uuid('id').primaryKey(),
    hostId: uuid('host_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('calls_created').on(t.createdAt), index('calls_host').on(t.hostId)],
);

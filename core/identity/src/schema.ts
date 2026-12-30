import {
  type Locale,
  type NotificationPrefs,
  type WebPushSubscription,
  APPROVAL_KINDS,
  LOCATION_SHARING,
  MESSAGE_PERMISSIONS,
  MODES,
  PROFILE_VISIBILITIES,
  RECORDED_PURPOSES,
  type WaitingNotice,
} from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  jsonb,
  customType,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** Esquema propio del módulo de identidad, en su base de datos separada (NFR-08, SEC-20). */
export const identity = pgSchema('identity');
/** Lo que es del servidor y no de un módulo. */
export const server = pgSchema('server');

/** Bajas empezadas y sin acabar, y las que hay que repetir tras restaurar una copia. */
export const deletedAccounts = server.table('deleted_accounts', { id: uuid('id').primaryKey() });

const bytea = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Uint8Array<ArrayBuffer> }>({
  dataType: () => 'bytea',
});
export const VERIFICATION_STATES = ['none', 'pending', 'approved', 'rejected', 'underage'] as const;

/** Para qué se hace una comprobación: verificar la cuenta, o reactivarla si está congelada. */
export const VERIFICATION_PURPOSES = ['identity', 'reactivate'] as const;

/** Para qué se pidió un código: entrar, confirmar una acción delicada o añadir un contacto. */
export const OTP_PURPOSES = ['login', 'confirm', 'contact'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const accounts = identity.table(
  'accounts',
  {
    id: uuid('id').primaryKey(),
    status: text('status', { enum: ['active', 'frozen'] })
      .notNull()
      .default('active'),
    username: text('username').unique(),
    displayName: text('display_name'),
    /** Cambios de @usuario desde `renamesSince`: tienen tope. */
    renames: integer('renames').notNull().default(0),
    renamesSince: ts('renames_since'),
    termsVersion: text('terms_version').notNull(),
    adultConfirmedAt: ts('adult_confirmed_at').notNull(),
    /** Resultado de la verificación de identidad y edad (NUC-05, NUC-06). Nunca el documento. */
    verification: text('verification', { enum: VERIFICATION_STATES }).notNull().default('none'),
    verifiedAt: ts('verified_at'),
    /** Bloqueo de emergencia (NUC-25). */
    frozenAt: ts('frozen_at'),
    /**
     * Medida de moderación (TRV-07): `restringida` deja de mostrarse a los demás; `cerrada` no puede
     * entrar. Va aparte de `status` para que el bloqueo de emergencia no la deshaga.
     */
    moderation: text('moderation', { enum: ['none', 'restringida', 'cerrada'] })
      .notNull()
      .default('none'),
    moderatedAt: ts('moderated_at'),
    /**
     * Dinero de una cuenta cerrada por estafa: `retenido` hasta que soporte lo mira y `liberado`
     * después, aunque la moderación vuelva a calcular la misma medida. Nulo en las demás.
     */
    funds: text('funds', { enum: ['retenido', 'liberado'] }),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('accounts_username_prefix_idx').on(t.username.op('text_pattern_ops'))],
);

/** Sesiones de verificación con el proveedor. Solo guardan el estado y si es mayor de edad. */
export const verifications = identity.table(
  'verifications',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    purpose: text('purpose', { enum: VERIFICATION_PURPOSES }).notNull().default('identity'),
    status: text('status', { enum: ['pending', 'approved', 'rejected', 'needs_review'] }).notNull(),
    isAdult: boolean('is_adult'),
    createdAt: ts('created_at').notNull(),
    completedAt: ts('completed_at'),
    /** Cuándo la decidió una persona del equipo: a su dueño hay que avisarle, porque no estaba mirando. */
    reviewedAt: ts('reviewed_at'),
    /** Contraseñas falladas al reactivar con este selfie: cada uno vale para unas pocas (NUC-25). */
    failedProofs: integer('failed_proofs').notNull().default(0),
  },
  (t) => [index('verifications_account_idx').on(t.accountId)],
);

const contactColumns = () => ({
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  channel: text('channel', { enum: ['phone', 'email'] }).notNull(),
  sealedValue: text('sealed_value').notNull(),
});

/** Teléfono o email: se busca por huella con clave y se guarda cifrado (SEC-15). */
export const contacts = identity.table(
  'contacts',
  {
    digest: text('digest').primaryKey(),
    ...contactColumns(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('contacts_account_idx').on(t.accountId)],
);

/**
 * Los @usuario de antes. Sirven un tiempo para recuperar la cuenta, y nadie más los puede coger:
 * quien roba una sesión cambia el @usuario para que su dueño no la encuentre (NUC-14).
 */
export const previousUsernames = identity.table(
  'previous_usernames',
  {
    username: text('username').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    changedAt: ts('changed_at').notNull(),
  },
  (t) => [index('previous_usernames_account_idx').on(t.accountId)],
);

/**
 * Contactos de cuentas cerradas que se han borrado: con ellos no se abre otra hasta que pase el
 * plazo. Solo la huella, que no dice de quién era.
 */
export const closedContacts = identity.table('closed_contacts', {
  digest: text('digest').primaryKey(),
  deletedAt: ts('deleted_at').notNull(),
});

/**
 * Huellas de los contactos de cuentas borradas que ya usaron el mes gratis o una invitación (NUC-21,
 * TRV-13): se dan una vez por persona, no cada vez que alguien se borra y vuelve.
 */
export const usedPerks = identity.table('used_perks', {
  digest: text('digest').primaryKey(),
  trial: boolean('trial').notNull(),
  invitation: boolean('invitation').notNull(),
  deletedAt: ts('deleted_at').notNull(),
});

/**
 * Contactos quitados hace poco. Quien roba una sesión cambia el correo por el suyo: al recuperar la
 * cuenta vuelve el que había antes (NUC-14).
 */
export const removedContacts = identity.table(
  'removed_contacts',
  {
    id: uuid('id').primaryKey(),
    digest: text('digest').notNull(),
    ...contactColumns(),
    addedAt: ts('added_at').notNull(),
    removedAt: ts('removed_at').notNull(),
  },
  (t) => [index('removed_contacts_account_idx').on(t.accountId)],
);

export const otpChallenges = identity.table(
  'otp_challenges',
  {
    id: text('id').primaryKey(),
    purpose: text('purpose', { enum: OTP_PURPOSES }).notNull().default('login'),
    contactDigest: text('contact_digest').notNull(),
    channel: text('channel', { enum: ['phone', 'email'] }).notNull(),
    sealedDestination: text('sealed_destination').notNull(),
    codeDigest: text('code_digest').notNull(),
    termsVersion: text('terms_version'),
    adultConfirmed: boolean('adult_confirmed').notNull().default(false),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('otp_contact_created_idx').on(t.contactDigest, t.createdAt)],
);

/** Inicio de sesión a medias: código correcto, falta la contraseña de dos pasos. */
export const pendingLogins = identity.table(
  'pending_logins',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    deviceName: text('device_name').notNull(),
    platform: text('platform').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('pending_logins_account_idx').on(t.accountId)],
);

export const secondFactors = identity.table('second_factors', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  sealedHint: text('sealed_hint'),
  createdAt: ts('created_at').notNull(),
  /** Fallos seguidos, desde cualquier dispositivo, y hasta cuándo hay que esperar para probar otra. */
  failures: integer('failures').notNull().default(0),
  retryAt: ts('retry_at'),
});

export const passkeys = identity.table(
  'passkeys',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    publicKey: bytea('public_key').notNull(),
    counter: bigint('counter', { mode: 'number' }).notNull(),
    transports: text('transports')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: ts('created_at').notNull(),
    lastUsedAt: ts('last_used_at'),
  },
  (t) => [index('passkeys_account_idx').on(t.accountId)],
);

export const webauthnChallenges = identity.table(
  'webauthn_challenges',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['register', 'login'] }).notNull(),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    challenge: text('challenge').notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('webauthn_challenges_account_idx').on(t.accountId)],
);

export const sessions = identity.table(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    deviceName: text('device_name').notNull(),
    platform: text('platform').notNull(),
    createdAt: ts('created_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull(),
    revokedAt: ts('revoked_at'),
    /** Última vez que su dueño confirmó con un código que es quien dice (EST-60). */
    confirmedAt: ts('confirmed_at'),
    /** Huella del contacto por el que llegó ese código. */
    confirmedContact: text('confirmed_contact'),
  },
  (t) => [index('sessions_account_idx').on(t.accountId)],
);

/** Tokens opacos guardados solo como huella. Los de refresco se usan una vez (SEC-09). */
export const sessionTokens = identity.table(
  'session_tokens',
  {
    digest: text('digest').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['access', 'refresh'] }).notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
  },
  (t) => [
    index('session_tokens_session_idx').on(t.sessionId),
    index('session_tokens_expires_idx').on(t.expiresAt),
  ],
);

/** Ajustes de cada modo. Sin fila, valen los valores por defecto (NUC-09, NUC-10). */
export const modes = identity.table(
  'modes',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    mode: text('mode', { enum: MODES }).notNull(),
    enabled: boolean('enabled').notNull(),
    visibility: text('visibility', { enum: PROFILE_VISIBILITIES }).notNull(),
    messages: text('messages', { enum: MESSAGE_PERMISSIONS }).notNull(),
    location: text('location', { enum: LOCATION_SHARING }).notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.mode] })],
);

/** Registro de consentimientos: solo se añaden filas, con versión y fecha (NUC-23). El id da el orden. */
export const consents = identity.table(
  'consents',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    purpose: text('purpose', { enum: RECORDED_PURPOSES }).notNull(),
    granted: boolean('granted').notNull(),
    version: text('version').notNull(),
    decidedAt: ts('decided_at').notNull(),
  },
  (t) => [index('consents_account_idx').on(t.accountId, t.id)],
);

/** Bloqueo global: una fila por pareja y vale en todos los pilares (NUC-19). */
export const blocks = identity.table(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('blocks_blocked_idx').on(t.blockedId),
  ],
);

/** Preferencias de avisos (NUC-16), validadas con el contrato antes de guardarse. */
export const notificationPrefs = identity.table('notification_prefs', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  prefs: jsonb('prefs').$type<NotificationPrefs>().notNull(),
  /** Última vez que abrió el centro de avisos (TRV-04). */
  seenAt: ts('seen_at'),
  updatedAt: ts('updated_at').notNull(),
});

/** A dónde avisar a una sesión con la app cerrada (NUC-16). Si los recoge él, la huella de su llave. */
export const pushTokens = identity.table('push_tokens', {
  sessionId: uuid('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  /** Por dónde le llegan: Apple, Google, su navegador o los recoge el propio móvil (D-293). */
  kind: text('kind', { enum: ['apple', 'google', 'web', 'mailbox'] })
    .notNull()
    .default('apple'),
  /** Claves del navegador, si los avisos van por la web. */
  webKeys: jsonb('web_keys').$type<WebPushSubscription['keys']>(),
  /** Cifrada: con la que se cierra lo que enseña el aviso en un iPhone (D-299). */
  previewKey: text('preview_key'),
  language: text('language').$type<Locale>().notNull(),
  noticedAt: ts('noticed_at').notNull(),
  /** El último aviso para un móvil que los recoge él: genérico, como todos. */
  waiting: jsonb('waiting').$type<NonNullable<WaitingNotice['notice']>>(),
});

/** Lo que un navegador pide y se aprueba desde el móvil (D-290). */
export const approvals = identity.table(
  'approvals',
  {
    id: uuid('id').primaryKey(),
    /** Huella del secreto que tiene quien lo pide: con él recoge la respuesta. */
    digest: text('digest').notNull().unique(),
    kind: text('kind', { enum: APPROVAL_KINDS }).notNull(),
    /** Vacío mientras no se sepa de quién es: al entrar lo pone el móvil que lo aprueba. */
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    /** Al entrar con el móvil, huella del código que se escanea o se escribe. */
    codeDigest: text('code_digest').unique(),
    /** El paso intermedio de los dos pasos que se da por bueno. */
    pendingId: text('pending_id')
      .unique()
      .references(() => pendingLogins.id, { onDelete: 'cascade' }),
    /** La sesión que confirma una acción delicada. */
    sessionId: uuid('session_id')
      .unique()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    deviceName: text('device_name').notNull(),
    /** Lo que enseña el navegador y hay que escribir en el móvil. */
    number: integer('number'),
    status: text('status', { enum: ['waiting', 'approved', 'denied'] })
      .notNull()
      .default('waiting'),
    approvedBy: uuid('approved_by').references(() => sessions.id, { onDelete: 'cascade' }),
    sealedChats: text('sealed_chats'),
    createdAt: ts('created_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [
    index('approvals_account_idx').on(t.accountId),
    index('approvals_approved_by_idx').on(t.approvedBy),
  ],
);
/** Recuperaciones de cuenta (NUC-14). El identificador que tiene el usuario solo se guarda como huella. */
export const recoveries = identity.table(
  'recoveries',
  {
    digest: text('digest').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    verificationId: text('verification_id').notNull(),
    status: text('status', {
      enum: ['verifying', 'waiting', 'rejected', 'cancelled', 'completed'],
    }).notNull(),
    readyAt: ts('ready_at'),
    completedAt: ts('completed_at'),
    /** La sesión que abrió al terminar: solo mientras siga abierta se puede repetir el final. */
    sessionId: uuid('session_id'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('recoveries_account_idx').on(t.accountId)],
);

/** Suscripción a LUMEN Plus (NUC-21). La compra la confirma `StoreBilling`; aquí solo el estado. */
export const subscriptions = identity.table('subscriptions', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  tier: text('tier', { enum: ['plus', 'total'] }).notNull(),
  startedAt: ts('started_at').notNull(),
  /** Fin del mes de prueba; se guarda aunque se cancele para no repetirlo. */
  trialEndsAt: ts('trial_ends_at'),
  renewsAt: ts('renews_at').notNull(),
  cancelledAt: ts('cancelled_at'),
});

/** Quién invitó a quién (TRV-13). Cada cuenta solo puede haber sido invitada una vez. */
export const invitations = identity.table(
  'invitations',
  {
    inviteeId: uuid('invitee_id')
      .primaryKey()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    inviterId: uuid('inviter_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    acceptedAt: ts('accepted_at').notNull(),
  },
  (t) => [index('invitations_inviter_idx').on(t.inviterId)],
);

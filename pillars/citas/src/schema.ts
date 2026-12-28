import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  DatingPlan,
  DatingReport,
  DatingReportReason,
  Gender,
  Intention,
  LikedItem,
  Prompt,
} from '@lumen/contracts';

/** Esquema del pilar Citas. Nombre, usuario y verificación viven en la identidad (regla global 2). */
export const citas = pgSchema('citas');

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Respuesta guardada: texto, o el id de una foto o nota de voz propia. */
export interface StoredAnswer {
  prompt: Prompt;
  kind: 'texto' | 'foto' | 'voz';
  text: string | null;
  mediaId: string | null;
}

/** Lo que se guarda cifrado de cada perfil. */
export interface SensitiveProfile {
  gender: Gender;
  intention: Intention;
}

/** Lo que se guarda cifrado de cada preferencia. */
export interface SensitivePreferences {
  interestedIn: Gender[];
  intentions: Intention[];
}

/**
 * Lo que se guarda cifrado de cada denuncia: el detalle, los mensajes que se decidió adjuntar y cómo
 * era el perfil en ese momento, porque la persona denunciada puede cambiarlo o borrarlo después.
 */
export interface ReportEvidence extends Pick<DatingReport, 'details' | 'messages'> {
  /** Lo que escribió con su like la persona denunciada: denunciarla lo borra. */
  comment?: { text: string; sentAt: string };
  /** Falta en las denuncias anteriores a guardarlo. */
  profile?: { text: string; mediaIds: string[] };
  /** Quién decía ser: puede borrar el perfil o cambiarse el nombre antes de que se mire. */
  declared?: { name: string | null; birthDate: string; gender: Gender };
}

/** Perfil de Citas, independiente del de Social y del de Trabajo (CIT-01, CIT-02). */
export const profiles = citas.table(
  'profiles',
  {
    accountId: uuid('account_id').primaryKey(),
    /**
     * Con qué id ve el perfil quien no tiene match: el de la cuenta llevaría a su Social, y conocer el
     * de Social serviría para saber si usa Citas. Al borrar el perfil y crear otro, cambia.
     */
    id: uuid('id').notNull().unique().defaultRandom(),
    birthDate: date('birth_date', { mode: 'string' }).notNull(),
    /** Género e intención, cifrados a nivel de campo (SEC-15): ver `SensitiveProfile`. */
    sensitive: text('sensitive').notNull(),
    job: text('job').notNull().default(''),
    city: text('city').notNull().default(''),
    /** Fotos en el orden en que se muestran. */
    photoIds: jsonb('photo_ids').$type<string[]>().notNull(),
    answers: jsonb('answers').$type<StoredAnswer[]>().notNull(),
    /** Pregunta para empezar que responde cada match (CIT-11). */
    opener: text('opener'),
    /** Ubicación en una cuadrícula de unos 5 km, solo para calcular distancias (CIT-05, CIT-34). */
    lat: doublePrecision('lat'),
    lon: doublePrecision('lon'),
    /**
     * La que cuenta para los demás: cambia una vez al día como mucho. Con la de ahora, preguntando a
     * menudo se seguiría a alguien por la ciudad (CIT-34).
     */
    shownLat: doublePrecision('shown_lat'),
    shownLon: doublePrecision('shown_lon'),
    shownAt: ts('shown_at'),
    /** Último cambio de género: entre uno y otro pasan 30 días. */
    genderChangedAt: ts('gender_changed_at'),
    /** Pausado: no sale en Descubrir, pero conserva sus matches (CIT-28). */
    paused: boolean('paused').notNull().default(false),
    /** Incógnito: solo lo ven las personas a las que ha dado like (CIT-28). */
    incognito: boolean('incognito').notNull().default(false),
    /** Cuándo dio el consentimiento explícito para los datos sensibles (RGPD art. 9.2.a). */
    consentedAt: ts('consented_at').notNull(),
    /** Versión del texto que aceptó (NUC-23). */
    consentVersion: text('consent_version').notNull(),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
    /** El último día que abrió Citas: a quien ya no entra no se le enseña a gente nueva. */
    seenOn: date('seen_on', { mode: 'string' }).notNull().defaultNow(),
    /**
     * Ya no se usa: la retirada está en `removals`. La lee la versión anterior del servidor, así que se
     * quita en un despliegue posterior (D-185).
     */
    removedAt: ts('removed_at'),
  },
  // Descubrir recorre por tandas los últimos en cambiar.
  (t) => [index('profiles_recent').on(t.updatedAt, t.accountId)],
);

/**
 * Perfiles retirados por moderación (TRV-07): nadie más los ve hasta que se revoque la decisión. Va
 * por cuenta y no en el perfil, para que borrarlo y crear otro no anule la retirada.
 */
export const removals = citas.table('removals', {
  accountId: uuid('account_id').primaryKey(),
  removedAt: ts('removed_at').notNull(),
  /** Cuándo caduca, si viene de una cuenta anterior con el mismo contacto. */
  until: ts('until'),
});

/**
 * Lo que se recuerda de un perfil o una cuenta que se ha borrado, para que volver no anule una
 * separación o una retirada: ver `TraceService`.
 */
export const traces = citas.table(
  'traces',
  {
    /** La cuenta, o la huella de un contacto que da la identidad. */
    key: text('key').primaryKey(),
    sealed: text('sealed').notNull(),
    until: ts('until').notNull(),
  },
  (t) => [index('traces_until').on(t.until)],
);

/** Fotos y notas de voz subidas, ya sin metadatos (SEC-31). */
export const media = citas.table(
  'media',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    kind: text('kind', { enum: ['foto', 'voz'] }).notNull(),
    objectKey: text('object_key').notNull(),
    bytes: integer('bytes').notNull(),
    durationMs: integer('duration_ms'),
    /** Estaba en un perfil denunciado: no se borra antes, aunque ya solo la vea moderación. */
    heldUntil: ts('held_until'),
    /** Ya no la usa el perfil y su archivo se está borrando: no se puede volver a poner. */
    removingAt: ts('removing_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('media_owner').on(t.ownerId)],
);

/** A quién quiere ver cada persona (CIT-34). Sin fila, valores por defecto según su edad. */
export const preferences = citas.table('preferences', {
  accountId: uuid('account_id').primaryKey(),
  /** A quién quiere ver e intenciones, cifrados a nivel de campo (SEC-15): ver `SensitivePreferences`. */
  sensitive: text('sensitive').notNull(),
  ageMin: integer('age_min').notNull(),
  ageMax: integer('age_max').notNull(),
  maxDistanceKm: integer('max_distance_km').notNull(),
  expandRange: boolean('expand_range').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

/** Likes, con la foto o respuesta que gustó y un comentario opcional (CIT-06), y destacados (CIT-07). */
export const likes = citas.table(
  'likes',
  {
    likerId: uuid('liker_id').notNull(),
    targetId: uuid('target_id').notNull(),
    item: jsonb('item').$type<LikedItem>(),
    comment: text('comment'),
    superlike: boolean('superlike').notNull().default(false),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.likerId, t.targetId] }),
    index('likes_target').on(t.targetId, t.createdAt),
  ],
);

/**
 * Lo gastado de un tope, aparte de los likes: deshacer un match, denunciar, bloquear o borrar el
 * perfil no lo devuelve. Pasado el plazo del tope, se borra.
 */
const uses = (name: string) =>
  citas.table(
    name,
    {
      id: uuid('id').primaryKey(),
      accountId: uuid('account_id').notNull(),
      usedAt: ts('used_at').notNull(),
    },
    (t) => [index(`${name}_account`).on(t.accountId, t.usedAt)],
  );
/** Likes destacados de los últimos 7 días (CIT-07). */
export const superlikeUses = uses('superlike_uses');
/** Likes a gente nueva del último día. */
export const likeUses = uses('like_uses');

/** Perfiles descartados: no vuelven a salir en Descubrir (CIT-05). */
export const passes = citas.table(
  'passes',
  {
    passerId: uuid('passer_id').notNull(),
    targetId: uuid('target_id').notNull(),
    /** Separadas para siempre, no un simple descarte: match deshecho o denuncia (CIT-24, CIT-38). */
    separated: boolean('separated').notNull().default(false),
    /** Cuándo lo descartó esta persona, haya o no separación: es lo que sale en su copia de datos. */
    passedAt: ts('passed_at'),
    /** Cuándo le dio el like que retiró al pasar: si vuelve a darlo, no es un aviso nuevo. */
    likedAt: ts('liked_at'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.passerId, t.targetId] }), index('passes_target').on(t.targetId)],
);

/**
 * Matches que ya no lo son (deshechos, bloqueados o con el perfil borrado), una fila por persona.
 * Durante 30 días se puede denunciar a quien ya no se ve (CIT-24).
 */
export const endedMatches = citas.table(
  'ended_matches',
  {
    accountId: uuid('account_id').notNull(),
    otherId: uuid('other_id').notNull(),
    endedAt: ts('ended_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.otherId] }), index('ended_other').on(t.otherId)],
);

/** Denuncias de perfiles de Citas (CIT-24), para la cola de moderación (TRV-22). */
export const reports = citas.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    /** Vacío si esa persona borró su cuenta: las pruebas duran lo que haga falta al caso. */
    reporterId: uuid('reporter_id'),
    targetId: uuid('target_id'),
    reason: text('reason').$type<DatingReportReason>().notNull(),
    /** Detalle y mensajes adjuntos, cifrados a nivel de campo: ver `ReportEvidence`. Vacío al caducar. */
    evidence: text('evidence'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    index('reports_target').on(t.targetId, t.createdAt),
    index('reports_reporter').on(t.reporterId),
  ],
);

/** A quién se oculta cada persona: contactos de su agenda o personas concretas (CIT-36). */
export const hidden = citas.table(
  'hidden',
  {
    ownerId: uuid('owner_id').notNull(),
    hiddenId: uuid('hidden_id').notNull(),
    source: text('source', { enum: ['contacto', 'persona'] }).notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.hiddenId, t.source] }),
    index('hidden_hidden').on(t.hiddenId),
  ],
);

/** Plan de pago simulado de cada persona (CIT-30); sin fila, gratis. */
export const plans = citas.table('plans', {
  accountId: uuid('account_id').primaryKey(),
  plan: text('plan').$type<Exclude<DatingPlan, 'gratis'>>().notNull(),
  since: ts('since').notNull(),
  /** Cuándo lo dejó: soporte lo necesita para un desistimiento. Desde entonces es gratis. */
  leftAt: ts('left_at'),
});

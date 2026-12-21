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

/** Perfil de Citas, independiente del de Social y del de Trabajo (CIT-01, CIT-02). */
export const profiles = citas.table('profiles', {
  accountId: uuid('account_id').primaryKey(),
  birthDate: date('birth_date', { mode: 'string' }).notNull(),
  gender: text('gender').$type<Gender>().notNull(),
  intention: text('intention').$type<Intention>().notNull(),
  job: text('job').notNull().default(''),
  city: text('city').notNull().default(''),
  /** Fotos en el orden en que se muestran. */
  photoIds: jsonb('photo_ids').$type<string[]>().notNull(),
  answers: jsonb('answers').$type<StoredAnswer[]>().notNull(),
  /** Pregunta para empezar que responde cada match (CIT-11). */
  opener: text('opener'),
  /** Ubicación redondeada a unos 1 km, solo para calcular distancias (CIT-05, CIT-34). */
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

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
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('media_owner').on(t.ownerId)],
);

/** A quién quiere ver cada persona (CIT-34). Sin fila, valores por defecto según su edad. */
export const preferences = citas.table('preferences', {
  accountId: uuid('account_id').primaryKey(),
  interestedIn: jsonb('interested_in').$type<Gender[]>().notNull(),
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

/** Perfiles descartados: no vuelven a salir en Descubrir (CIT-05). */
export const passes = citas.table(
  'passes',
  {
    passerId: uuid('passer_id').notNull(),
    targetId: uuid('target_id').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.passerId, t.targetId] })],
);

/** Denuncias de perfiles de Citas (CIT-24), para la cola de moderación (TRV-22). */
export const reports = citas.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    reporterId: uuid('reporter_id').notNull(),
    targetId: uuid('target_id').notNull(),
    reason: text('reason').$type<DatingReportReason>().notNull(),
    details: text('details'),
    /** Mensajes que quien denuncia decidió adjuntar. */
    messages: jsonb('messages').$type<DatingReport['messages']>().notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('reports_target').on(t.targetId, t.createdAt)],
);

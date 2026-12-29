import { z } from 'zod';
import { IsoDateTimeSchema } from './common';
import type { Pillar } from './pillars';

/** Modos de perfil separados bajo una misma cuenta (NUC-09). */
export const MODES = ['social', 'dating', 'work'] as const;
export const ModeKeySchema = z.enum(MODES);
export type ModeKey = z.infer<typeof ModeKeySchema>;

export const PROFILE_VISIBILITIES = ['public', 'private', 'verified'] as const;
export const MESSAGE_PERMISSIONS = ['everyone', 'followers', 'matches', 'nobody'] as const;
export const LOCATION_SHARING = ['nobody', 'approximate'] as const;

/** Quién ve cada modo y quién puede escribir en él (NUC-10). */
export const ModeSettingsSchema = z
  .object({
    mode: ModeKeySchema,
    enabled: z.boolean(),
    visibility: z.enum(PROFILE_VISIBILITIES),
    messages: z.enum(MESSAGE_PERMISSIONS),
    location: z.enum(LOCATION_SHARING),
  })
  .strict();
export type ModeSettings = z.infer<typeof ModeSettingsSchema>;
type ModeChoices = Pick<ModeSettings, 'visibility' | 'messages' | 'location'>;

/** Valores permitidos en cada modo: en Citas solo te ven personas verificadas y solo te escriben tus matches. */
export const MODE_OPTIONS: Record<
  ModeKey,
  { [K in keyof ModeChoices]: readonly ModeChoices[K][] }
> = {
  social: {
    visibility: ['public', 'private'],
    messages: ['everyone', 'followers', 'nobody'],
    location: ['nobody', 'approximate'],
  },
  dating: {
    visibility: ['verified'],
    messages: ['matches', 'nobody'],
    location: ['nobody', 'approximate'],
  },
  work: {
    visibility: ['public', 'private'],
    messages: ['everyone', 'nobody'],
    location: ['nobody', 'approximate'],
  },
};

/** Valores por defecto: solo Social activo y nada de ubicación (privacidad por defecto, SEC-15). */
export const MODE_DEFAULTS: Record<ModeKey, Omit<ModeSettings, 'mode'>> = {
  social: { enabled: true, visibility: 'public', messages: 'everyone', location: 'nobody' },
  dating: { enabled: false, visibility: 'verified', messages: 'matches', location: 'nobody' },
  work: { enabled: false, visibility: 'public', messages: 'everyone', location: 'nobody' },
};

/** En Trabajo nadie sigue a nadie: las apps que aún ofrecen «Seguidores» ahí eligen a todos. */
export const messagesIn = (mode: ModeKey, messages: ModeSettings['messages']) =>
  mode === 'work' && messages === 'followers' ? 'everyone' : messages;

export const ModesResponseSchema = z.object({ modes: z.array(ModeSettingsSchema) }).strict();

export const UpdateModeRequestSchema = ModeSettingsSchema.omit({ mode: true })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Indica al menos un ajuste.' });
export type UpdateModeRequest = z.infer<typeof UpdateModeRequestSchema>;

/**
 * Los ajustes de un modo que guarda su propio pilar (la cuenta privada de Social, la pausa y la
 * ubicación de Citas): así «Modos y privacidad» y el perfil nunca dicen cosas distintas.
 */
export interface ModeSource {
  read(accountId: string): Promise<Partial<ModeSettings>>;
  write(accountId: string, change: UpdateModeRequest): Promise<void>;
}

/** Los ajustes que hoy cambian algo en cada modo: los demás no se enseñan (NUC-10). */
export const MODE_CHOICES: Record<ModeKey, readonly (keyof ModeChoices)[]> = {
  social: ['visibility', 'messages'],
  dating: ['visibility', 'messages', 'location'],
  work: ['messages'],
};

/**
 * Finalidades que piden consentimiento (NUC-10, NUC-23, NUC-24). Lo opcional empieza desactivado;
 * cada cruce entre modos se pide por separado y se puede retirar.
 */
export const CONSENT_PURPOSES = [
  'analytics',
  'ads',
  'news',
  'cross_contacts_dating',
  'cross_reviews_work',
  'cross_orders_food',
] as const;
export const ConsentPurposeSchema = z.enum(CONSENT_PURPOSES);
export type ConsentPurpose = z.infer<typeof ConsentPurposeSchema>;
/** Seguimiento opcional (NUC-24): desactivado hasta que se acepta. `news` llegará con sus envíos. */
export const OPTIONAL_PURPOSES = ['analytics', 'ads'] as const satisfies readonly ConsentPurpose[];
/** Cruces que existen. Los demás se añadirán con lo que hagan: no se pide permiso para nada. */
export const CROSSING_PURPOSES = ['cross_orders_food'] as const satisfies readonly ConsentPurpose[];

/** Versión vigente del texto de cada finalidad. Si cambia, la respuesta anterior deja de valer. */
export const CONSENT_VERSIONS: Record<ConsentPurpose, string> = {
  // Desde esta versión también cubre los fallos de la app.
  analytics: '2026-12-29',
  ads: '2026-12',
  news: '2026-12',
  cross_contacts_dating: '2026-12',
  cross_reviews_work: '2026-12',
  cross_orders_food: '2026-12',
};

export const ConsentSchema = z
  .object({
    purpose: ConsentPurposeSchema,
    granted: z.boolean(),
    version: z.string(),
    decidedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type Consent = z.infer<typeof ConsentSchema>;

export const ConsentsResponseSchema = z.object({ consents: z.array(ConsentSchema) }).strict();

export const UpdateConsentsRequestSchema = z
  .object({
    decisions: z
      .array(z.object({ purpose: ConsentPurposeSchema, granted: z.boolean() }).strict())
      .min(1)
      .max(CONSENT_PURPOSES.length),
  })
  .strict();
export type UpdateConsentsRequest = z.infer<typeof UpdateConsentsRequestSchema>;

/** Lo que queda en el historial: los Términos aceptados al crear la cuenta y cada consentimiento. */
export const RECORDED_PURPOSES = ['terms', ...CONSENT_PURPOSES] as const;

export const ConsentRecordSchema = ConsentSchema.extend({
  purpose: z.enum(RECORDED_PURPOSES),
  decidedAt: IsoDateTimeSchema,
}).strict();
export type ConsentRecord = z.infer<typeof ConsentRecordSchema>;
export const ConsentHistoryResponseSchema = z
  .object({ history: z.array(ConsentRecordSchema) })
  .strict();

/** Partes de la copia de datos (NUC-17). Cada una existe si su pilar está compilado. */
export const EXPORT_SECTIONS = [
  'account',
  'posts',
  'dating',
  'movements',
  'applications',
  'orders',
  'shop',
] as const;
export const ExportSectionSchema = z.enum(EXPORT_SECTIONS);
export type ExportSection = z.infer<typeof ExportSectionSchema>;
export const EXPORT_SECTION_PILLAR: Record<ExportSection, Pillar | null> = {
  account: null,
  posts: 'social',
  dating: 'citas',
  movements: 'banco',
  applications: 'trabajo',
  orders: 'comida',
  shop: 'tienda',
};

export const DataExportRequestSchema = z
  .object({ sections: z.array(ExportSectionSchema).min(1).max(EXPORT_SECTIONS.length) })
  .strict();
export type DataExportRequest = z.infer<typeof DataExportRequestSchema>;
export const DataExportSchema = z
  .object({
    generatedAt: IsoDateTimeSchema,
    sections: z.partialRecord(ExportSectionSchema, z.unknown()),
  })
  .strict();
export type DataExport = z.infer<typeof DataExportSchema>;

/** Tope de una lista para la copia de datos: entera, aunque la app enseñe menos. */
export const WHOLE_COPY = Number.MAX_SAFE_INTEGER;

export type ExportRow = Record<string, unknown>;

/**
 * Qué tablas de un módulo van en la copia y cuáles no, con el motivo. Una prueba lo compara con el
 * esquema: una tabla nueva sin apuntar aquí falla, en vez de quedarse fuera sin que nadie lo note.
 */
export interface CopyCoverage {
  included: string[];
  omitted: Record<string, string>;
}

/** Claves internas que no dicen nada de la persona. */
const INTERNAL = new Set([
  'objectKey',
  'posterKey',
  'thumbKey',
  'idempotencyKey',
  'providerRef',
  'runKey',
  'claimKey',
  'sessionId',
]);

/**
 * Junta las partes de un módulo para la copia de datos: lanza cada consulta y quita los bytes
 * (archivos y campos sellados) y las claves internas, que no van en el .json.
 */
export async function collectExport<T>(
  parts: Record<string, T>,
  load: (part: T) => Promise<ExportRow[]>,
): Promise<Record<string, ExportRow[]>> {
  const entries = await Promise.all(
    Object.entries(parts).map(async ([key, part]) => {
      const rows = await load(part);
      const clean = rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([k, v]) => !(v instanceof Uint8Array) && !INTERNAL.has(k)),
        ),
      );
      return [key, clean] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Si una parte de la copia no lleva nada: así no sale un pilar que nunca se ha usado. */
export const isEmptyCopy = (copy: Record<string, unknown>): boolean =>
  Object.values(copy).every((part) => part == null || (Array.isArray(part) && !part.length));

/** Borrar la cuenta exige confirmarlo de forma explícita en la propia petición. */
export const DeleteAccountRequestSchema = z.object({ confirm: z.literal(true) }).strict();

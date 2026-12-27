import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, knownOnly, LocaleSchema, visibleText } from './common';
import { ModerationOriginSchema } from './moderation';
import { StaffDatingSchema } from './citas';
import { StaffPlusSchema } from './plus';

/** Tema de un caso de soporte: el Núcleo (cuenta y mensajes) o un pilar (TRV-08). */
export const SupportTopicSchema = ModerationOriginSchema;
export type SupportTopic = z.infer<typeof SupportTopicSchema>;

export const SupportStatusSchema = z.enum(['abierto', 'en-revision', 'resuelto']);
export type SupportStatus = z.infer<typeof SupportStatusSchema>;

export const SUPPORT_TEXT_MAX = 2000;
export const SUPPORT_SUBJECT_MAX = 120;
/** Casos esperando respuesta del equipo a la vez por persona, para que la cola no se llene de duplicados. */
export const SUPPORT_OPEN_MAX = 5;
/**
 * Lo mismo por correo, sin haber entrado. Más alto porque cualquiera puede escribir el de otra persona:
 * con uno bajo le quitaría esta vía.
 */
export const SUPPORT_CONTACT_OPEN_MAX = 20;

const SupportTextSchema = visibleText(SUPPORT_TEXT_MAX);

export const SupportCaseSchema = z
  .object({
    id: IdSchema,
    /** Número corto para hablar del caso: S-<n>. */
    ref: z.string(),
    topic: SupportTopicSchema,
    subject: z.string(),
    status: SupportStatusSchema,
    /** De quién es el turno: el equipo tiene que contestar o la persona. */
    awaiting: z.enum(['equipo', 'persona']),
    /** Desde cuándo espera respuesta del equipo; `null` si no espera. */
    waitingSince: IsoDateTimeSchema.nullable(),
    openedAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type SupportCase = z.infer<typeof SupportCaseSchema>;
/** Los casos como los lee la app: uno que todavía no entiende no esconde los demás. */
export const ReceivedCasesSchema = knownOnly(SupportCaseSchema);

export const SupportMessageSchema = z
  .object({
    id: IdSchema,
    from: z.enum(['persona', 'equipo']),
    /** Nombre de pila de quien contesta del equipo. */
    staffName: z.string().nullable(),
    text: z.string(),
    sentAt: IsoDateTimeSchema,
  })
  .strict();
export type SupportMessage = z.infer<typeof SupportMessageSchema>;

export const SupportThreadSchema = z
  .object({ case: SupportCaseSchema, messages: z.array(SupportMessageSchema) })
  .strict();
export type SupportThread = z.infer<typeof SupportThreadSchema>;

/**
 * Lo pone quien escribe, y es el mismo si lo vuelve a mandar porque se cortó la red: así no queda
 * dos veces.
 */
const OwnIdSchema = IdSchema.optional();

export const SupportOpenSchema = z
  .object({
    id: OwnIdSchema,
    topic: SupportTopicSchema,
    subject: visibleText(SUPPORT_SUBJECT_MAX, 3),
    text: SupportTextSchema,
  })
  .strict();
export type SupportOpen = z.infer<typeof SupportOpenSchema>;

/** Quien no puede entrar en su cuenta escribe sin sesión y se le contesta por correo. */
export const SupportContactSchema = SupportOpenSchema.omit({ topic: true })
  .extend({
    email: z.email().max(200),
    /** Idioma del correo con la respuesta. */
    language: LocaleSchema.optional(),
  })
  .strict();
export type SupportContact = z.infer<typeof SupportContactSchema>;
/** Lo mismo exista o no una cuenta con ese correo. */
export const SupportContactedSchema = SupportCaseSchema.pick({ ref: true });
export type SupportContacted = z.infer<typeof SupportContactedSchema>;

export const SupportWriteSchema = z.object({ id: OwnIdSchema, text: SupportTextSchema }).strict();
export type SupportWrite = z.infer<typeof SupportWriteSchema>;

/** Caso en la cola del panel: sin nombre ni contacto de la persona (SEC-21). */
export const StaffSupportCaseSchema = SupportCaseSchema.extend({
  /** `null` si escribió sin entrar en su cuenta: no se sabe quién es, aunque diga serlo. */
  accountId: IdSchema.nullable(),
  username: z.string().nullable(),
  /** Minutos que lleva esperando respuesta del equipo; `null` si espera a la persona. */
  waitingMinutes: z.number().int().min(0).nullable(),
});
export type StaffSupportCase = z.infer<typeof StaffSupportCaseSchema>;

/** La cola que se enseña y cuántos casos hay en total. */
export const StaffSupportQueueSchema = z
  .object({ cases: z.array(StaffSupportCaseSchema), total: z.number().int().min(0) })
  .strict();
export type StaffSupportQueue = z.infer<typeof StaffSupportQueueSchema>;

/**
 * Contestar o cerrar dice hasta dónde se había leído (`updatedAt` del caso): si la persona ha
 * escrito después o alguien ya ha contestado, da CONFLICT y se vuelve a leer.
 */
export const StaffSupportSeenSchema = z.object({ seenAt: IsoDateTimeSchema }).strict();
export type StaffSupportSeen = z.infer<typeof StaffSupportSeenSchema>;
export const StaffSupportReplySchema = z
  .object({ text: SupportTextSchema, seenAt: IsoDateTimeSchema })
  .strict();
export type StaffSupportReply = z.infer<typeof StaffSupportReplySchema>;

export const StaffSupportThreadSchema = z
  .object({
    case: StaffSupportCaseSchema,
    messages: z.array(SupportMessageSchema),
    /** Adonde sale la respuesta de quien escribió sin entrar en su cuenta. */
    email: z.string().nullable(),
    /** Su LUMEN Plus, si tiene: para atender una baja o un desistimiento. */
    plus: StaffPlusSchema.nullable(),
    /** Lo que tiene en Citas, si el pilar está. */
    dating: StaffDatingSchema.nullable(),
    /** No se ha podido leer Citas: que no haya nada en `dating` no quiere decir que no tenga plan. */
    datingFailed: z.boolean(),
  })
  .strict();
export type StaffSupportThread = z.infer<typeof StaffSupportThreadSchema>;

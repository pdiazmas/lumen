import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { ModeKeySchema } from './privacy';

/**
 * Mensajería cifrada de extremo a extremo (MSG-01, SEC-17, SEC-18). El servidor solo guarda claves
 * públicas y sobres cifrados que no puede abrir: ni el texto ni el modo de la conversación.
 */

const base64 = (maxChars: number) => z.base64().min(1).max(maxChars);
/** Clave pública Curve25519 o Ed25519: 32 bytes. */
const PublicKeySchema = z.base64().length(44);
/** Identificador que da vodozemac a cada clave publicada. */
const KeyIdSchema = z.string().regex(/^[A-Za-z0-9+/]{1,16}$/);

/** Clave de un solo uso o de reserva, firmada con la clave Ed25519 del dispositivo. */
export const SignedKeySchema = z
  .object({ keyId: KeyIdSchema, publicKey: PublicKeySchema, signature: z.base64().length(88) })
  .strict();
export type SignedKey = z.infer<typeof SignedKeySchema>;

export const MAX_ONE_TIME_KEYS_PER_UPLOAD = 100;
/** Por debajo de este número de claves de un solo uso el cliente sube más. */
export const ONE_TIME_KEY_REFILL_THRESHOLD = 20;

export const RegisterDeviceRequestSchema = z
  .object({
    identityKey: PublicKeySchema,
    signingKey: PublicKeySchema,
    fallbackKey: SignedKeySchema,
    oneTimeKeys: z.array(SignedKeySchema).max(MAX_ONE_TIME_KEYS_PER_UPLOAD),
  })
  .strict();
export type RegisterDeviceRequest = z.infer<typeof RegisterDeviceRequestSchema>;
export const RegisterDeviceResponseSchema = z
  .object({ deviceId: z.number().int().min(1) })
  .strict();

export const UploadKeysRequestSchema = z
  .object({
    fallbackKey: SignedKeySchema.optional(),
    oneTimeKeys: z.array(SignedKeySchema).max(MAX_ONE_TIME_KEYS_PER_UPLOAD),
  })
  .strict();
export type UploadKeysRequest = z.infer<typeof UploadKeysRequestSchema>;
export const KeyCountResponseSchema = z.object({ oneTimeKeys: z.number().int() }).strict();

export const DeviceBundleSchema = z
  .object({
    deviceId: z.number().int().min(1),
    identityKey: PublicKeySchema,
    signingKey: PublicKeySchema,
    fallbackKey: SignedKeySchema,
    oneTimeKey: SignedKeySchema.optional(),
  })
  .strict();
export type DeviceBundleDto = z.infer<typeof DeviceBundleSchema>;
export const AccountBundlesResponseSchema = z
  .object({ accountId: IdSchema, devices: z.array(DeviceBundleSchema) })
  .strict();
export type AccountBundles = z.infer<typeof AccountBundlesResponseSchema>;

/** Dispositivos de una cuenta y su identidad, sin gastar claves: para saber a quién cifrar (EST-22). */
export const AccountDevicesResponseSchema = z
  .object({
    accountId: IdSchema,
    devices: z.array(DeviceBundleSchema.pick({ deviceId: true, identityKey: true }).strict()),
  })
  .strict();
export type AccountDevices = z.infer<typeof AccountDevicesResponseSchema>;

/** Móviles con mensajería que puede tener una cuenta: se manda un sobre a cada uno. */
export const MAX_DEVICES = 20;

/** Un mensaje cifrado cabe en 64 KiB; los archivos van aparte (MSG-09). */
export const MAX_ENVELOPE_CHARS = 90_000;
/** `prekey` abre la sesión (lleva las claves para el receptor); `message` va por una ya abierta. */
export const EnvelopeTypeSchema = z.enum(['prekey', 'message']);
export const OutgoingEnvelopeSchema = z
  .object({
    deviceId: z.number().int().min(1),
    /** Identidad del dispositivo para la que se cifró: si ha cambiado, el sobre no le sirve. */
    identityKey: PublicKeySchema,
    type: EnvelopeTypeSchema,
    body: base64(MAX_ENVELOPE_CHARS),
  })
  .strict();
export const SendMessageRequestSchema = z
  .object({
    recipientId: IdSchema,
    /** Un sobre por cada dispositivo del destinatario, ni más ni menos. */
    envelopes: z.array(OutgoingEnvelopeSchema).min(1).max(MAX_DEVICES),
    /** Merece avisar a quien tiene la app cerrada: el servidor no puede saberlo, va cifrado. */
    alert: z.literal(true).optional(),
  })
  .strict();
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;
export const SendMessageResponseSchema = z.object({ serverTimestamp: IsoDateTimeSchema }).strict();

/** Los sobres que siguen a `after`, el último recibido. */
export const InboxQuerySchema = z.object({ after: IdSchema.optional() }).strict();
export type InboxQuery = z.infer<typeof InboxQuerySchema>;

export const IncomingEnvelopeSchema = z
  .object({
    id: IdSchema,
    senderId: IdSchema,
    senderDeviceId: z.number().int().min(1),
    type: EnvelopeTypeSchema,
    body: base64(MAX_ENVELOPE_CHARS),
    serverTimestamp: IsoDateTimeSchema,
  })
  .strict();
export type IncomingEnvelope = z.infer<typeof IncomingEnvelopeSchema>;
export const INBOX_PAGE_SIZE = 100;
export const InboxResponseSchema = z
  .object({ envelopes: z.array(IncomingEnvelopeSchema), more: z.boolean() })
  .strict();
export const AckRequestSchema = z
  .object({ ids: z.array(IdSchema).min(1).max(INBOX_PAGE_SIZE) })
  .strict();
export type AckRequest = z.infer<typeof AckRequestSchema>;

/** Canal en tiempo real: el token va en el primer mensaje, nunca en la URL. */
export const StreamClientMessageSchema = z
  .object({ type: z.literal('auth'), accessToken: z.string().min(16).max(200) })
  .strict();
export const StreamServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }).strict(),
  z.object({ type: z.literal('envelopes') }).strict(),
]);
export type StreamServerMessage = z.infer<typeof StreamServerMessageSchema>;

/** Copia de seguridad cifrada en el dispositivo (MSG-28): el servidor guarda bytes opacos. */
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;
export const BackupInfoSchema = z
  .object({ size: z.number().int().min(0), updatedAt: IsoDateTimeSchema })
  .strict();
export const BackupInfoResponseSchema = z.object({ backup: BackupInfoSchema.nullable() }).strict();

/** Archivos cifrados en el móvil (MSG-09): el servidor guarda bytes opacos y los borra a los 30 días. */
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024 * 1024;
export const ATTACHMENT_RETENTION_DAYS = 30;
/** Lo que una cuenta puede tener subido a la vez; se libera al caducar cada adjunto. */
export const ATTACHMENT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;
export const AttachmentUploadResponseSchema = z.object({ id: IdSchema }).strict();

/**
 * Contenido que viaja cifrado entre dispositivos. El receptor lo valida como cualquier entrada
 * no fiable antes de guardarlo o mostrarlo.
 */
/** En letras. Con acentos o emojis ocupan hasta el triple y han de caber en un sobre (SRV-16). */
export const MAX_TEXT_LENGTH = 20_000;
/** Se puede editar un mensaje propio durante 15 minutos (MSG-10). */
export const EDIT_WINDOW_MS = 15 * 60_000;
export const REACTIONS = ['👍', '❤️', '😂', '😮', '🙏'] as const;
export type ReactionEmoji = (typeof REACTIONS)[number];

const TextSchema = z.string().min(1).max(MAX_TEXT_LENGTH);

export const AttachmentTypeSchema = z.enum(['image', 'video', 'voice', 'file']);
export type AttachmentType = z.infer<typeof AttachmentTypeSchema>;
/** Puntero a un archivo cifrado: la clave viaja solo dentro del mensaje cifrado. */
export const AttachmentPointerSchema = z
  .object({
    id: IdSchema,
    /** Clave del archivo (32 bytes en base64). */
    key: base64(44),
    type: AttachmentTypeSchema,
    mime: z
      .string()
      .regex(/^[\w.+-]+\/[\w.+-]+$/)
      .max(127),
    size: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
    name: z.string().min(1).max(255).optional(),
    width: z.number().int().positive().max(20_000).optional(),
    height: z.number().int().positive().max(20_000).optional(),
    durationMs: z
      .number()
      .int()
      .positive()
      .max(24 * 3600_000)
      .optional(),
  })
  .strict();
export type AttachmentPointer = z.infer<typeof AttachmentPointerSchema>;

export const SharedContactSchema = z
  .object({
    accountId: IdSchema,
    username: z.string().min(1).max(35),
    displayName: z.string().max(100).nullable(),
  })
  .strict();

/**
 * Grupos privados (MSG-02): el servidor no sabe que existen. Cada miembro guarda el estado del
 * grupo y lo cambia solo con actualizaciones cifradas que cumplen los permisos.
 */
export const MAX_GROUP_MEMBERS = 256;
export const MAX_GROUP_LABEL = 30;
/** Muy por encima de los cambios de un grupo real, y lejos del último entero que se puede contar. */
export const MAX_GROUP_REVISION = 1_000_000;
export const GroupRoleSchema = z.enum(['admin', 'member']);
export type GroupRole = z.infer<typeof GroupRoleSchema>;
export const GroupMemberSchema = z.object({ accountId: IdSchema, role: GroupRoleSchema }).strict();
export const GroupSettingsSchema = z
  .object({
    /** Quién puede enviar mensajes, añadir personas y cambiar el nombre del grupo. */
    onlyAdminsSend: z.boolean(),
    onlyAdminsAdd: z.boolean(),
    onlyAdminsEdit: z.boolean(),
  })
  .strict();
export const GroupLabelSchema = z.string().trim().min(1).max(MAX_GROUP_LABEL);
export const GroupStateSchema = z
  .object({
    id: IdSchema,
    name: z.string().trim().min(1).max(100),
    /** 0 es un grupo recién creado. Qué cambio vale lo dice la marca de cada parte (`stamps`). */
    revision: z.number().int().min(0).max(MAX_GROUP_REVISION),
    members: z
      .array(GroupMemberSchema)
      .min(1)
      .max(MAX_GROUP_MEMBERS)
      .refine((m) => new Set(m.map((x) => x.accountId)).size === m.length, 'Miembros repetidos'),
    settings: GroupSettingsSchema,
    /** Etiqueta de cada miembro en este grupo (MSG-03). */
    labels: z.record(IdSchema, GroupLabelSchema),
  })
  .strict();
export type GroupState = z.infer<typeof GroupStateSchema>;
/**
 * Lo que cambia, y nada más: dos cambios hechos a la vez se suman en vez de pisarse, y un nombre
 * nuevo no vuelve a meter a quien se acaba de expulsar (GRP2-01).
 */
export const GroupChangeSchema = z
  .object({
    /** Quien entra o cambia de función, tal como queda. */
    set: z.array(GroupMemberSchema).max(MAX_GROUP_MEMBERS),
    out: z.array(IdSchema).max(MAX_GROUP_MEMBERS),
    name: GroupStateSchema.shape.name.optional(),
    settings: GroupSettingsSchema.optional(),
  })
  .strict();
export type GroupChange = z.infer<typeof GroupChangeSchema>;
export type GroupSettings = z.infer<typeof GroupSettingsSchema>;

/** Quién dejó así una parte del grupo y cuándo: el cambio más nuevo de cada parte es el que queda. */
export const GroupStampSchema = z
  .object({
    at: IsoDateTimeSchema,
    /** El mensaje que lo cambió: desempata dos a la misma hora. */
    id: IdSchema,
    by: IdSchema,
    /** De un miembro, qué era antes; null si no estaba. */
    was: GroupRoleSchema.nullable().optional(),
    /** De quien mandaba, desde cuándo; sin ella, desde que se creó el grupo. */
    since: IsoDateTimeSchema.optional(),
  })
  .strict();
export type GroupStamp = z.infer<typeof GroupStampSchema>;
/** De cuántas personas que ya no están se recuerda quién las quitó: sin tope, no cabría en un sobre. */
export const MAX_ABSENT_STAMPS = 64;
/** Por miembro (su id), nombre (`name`) y permisos (`settings`). */
export const GroupStampsSchema = z.record(
  z.union([IdSchema, z.literal('name'), z.literal('settings')]),
  GroupStampSchema,
);

/** Encuestas (MSG-13) y eventos con asistencia (MSG-14). */
export const MAX_POLL_OPTIONS = 12;
export const PollSchema = z
  .object({
    question: z.string().trim().min(1).max(300),
    options: z.array(z.string().trim().min(1).max(100)).min(2).max(MAX_POLL_OPTIONS),
    multiple: z.boolean(),
  })
  .strict();
export type Poll = z.infer<typeof PollSchema>;
export const EventSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    startsAt: IsoDateTimeSchema,
    place: z.string().trim().min(1).max(200).optional(),
  })
  .strict();
export type ChatEvent = z.infer<typeof EventSchema>;
export const RsvpSchema = z.enum(['yes', 'maybe', 'no']);
export type Rsvp = z.infer<typeof RsvpSchema>;

const envelope = {
  v: z.literal(1),
  id: IdSchema,
  sentAt: IsoDateTimeSchema,
  mode: ModeKeySchema,
  /** En los sobres a nuestros otros dispositivos, con quién es la conversación. */
  conversationWith: IdSchema.optional(),
  /** Mensaje de un grupo: la conversación es el grupo. */
  groupId: IdSchema.optional(),
  /**
   * De quién a quién va cada sobre, dentro del cifrado: quien lo recibe no puede reenviarlo a otra
   * persona como si fuera suyo (SEC-22). Los pone y los quita el cliente.
   */
  from: IdSchema.optional(),
  to: IdSchema.optional(),
};
/** Lo que solo tiene sentido dentro de un grupo dice siempre en cuál (SEC-01). */
const inGroup = { ...envelope, groupId: IdSchema };
/** Plazos de los mensajes temporales (MSG-06): 24 horas, 7 días y 90 días, en segundos. */
export const DISAPPEARING_TIMERS = [86_400, 604_800, 7_776_000] as const;
export const TimerSchema = z.union(DISAPPEARING_TIMERS.map((t) => z.literal(t)));
export type DisappearingTimer = (typeof DISAPPEARING_TIMERS)[number];
/** Reenvíos (MSG-41): a partir de 5 se marca «reenviado muchas veces» y solo se reenvía a un chat. */
export const FREQUENTLY_FORWARDED = 5;
export const MAX_FORWARD_SCORE = 1000;

export const CallActionSchema = z.enum([
  'invite',
  'key',
  'decline',
  'busy',
  'end',
  /** Solo a los otros móviles de quien contesta: dejan de sonar. */
  'answered',
]);
export type CallAction = z.infer<typeof CallActionSchema>;
/** Clave de 32 bytes en base64 con la que los móviles cifran audio y vídeo de una llamada. */
export const CallKeySchema = z.base64().length(44);

/** Mensajes que se ven en el chat: se pueden responder y reenviar. */
const visible = {
  ...envelope,
  replyTo: IdSchema.optional(),
  /** Cuántas veces se ha reenviado ya este contenido. */
  forwarded: z.number().int().min(1).max(MAX_FORWARD_SCORE).optional(),
  /** Mensaje temporal: se borra para todos este número de segundos después de enviarlo. */
  expiresIn: TimerSchema.optional(),
};

export const ChatContentSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...visible,
      kind: z.literal('text'),
      text: TextSchema,
      /** Cuentas mencionadas con @ en un grupo. */
      mentions: z.array(IdSchema).max(MAX_GROUP_MEMBERS).optional(),
    })
    .strict(),
  z
    .object({
      ...visible,
      kind: z.literal('attachment'),
      attachment: AttachmentPointerSchema,
      caption: TextSchema.optional(),
      /** Foto o vídeo que se abre una sola vez (MSG-05). */
      viewOnce: z.boolean().optional(),
    })
    .strict(),
  z.object({ ...visible, kind: z.literal('contact'), contact: SharedContactSchema }).strict(),
  /** Reacción a un mensaje; null la quita. */
  z
    .object({
      ...envelope,
      kind: z.literal('reaction'),
      targetId: IdSchema,
      emoji: z.enum(REACTIONS).nullable(),
    })
    .strict(),
  z.object({ ...envelope, kind: z.literal('edit'), targetId: IdSchema, text: TextSchema }).strict(),
  /** Borrar para todos. */
  z.object({ ...envelope, kind: z.literal('delete'), targetId: IdSchema }).strict(),
  z.object({ ...visible, kind: z.literal('poll'), poll: PollSchema }).strict(),
  /** Voto en una encuesta: índices de las opciones; vacío lo retira. */
  z
    .object({
      ...envelope,
      kind: z.literal('vote'),
      targetId: IdSchema,
      choices: z
        .array(
          z
            .number()
            .int()
            .min(0)
            .max(MAX_POLL_OPTIONS - 1),
        )
        .max(MAX_POLL_OPTIONS),
    })
    .strict(),
  z.object({ ...visible, kind: z.literal('event'), event: EventSchema }).strict(),
  z
    .object({ ...envelope, kind: z.literal('rsvp'), targetId: IdSchema, answer: RsvpSchema })
    .strict(),
  /**
   * El grupo entero, para quien no lo conoce, y lo que cambia, para quien ya lo tiene. Al entrar se
   * recibe también el plazo de los mensajes temporales (GRP2-09).
   */
  z
    .object({
      ...inGroup,
      kind: z.literal('group'),
      group: GroupStateSchema,
      change: GroupChangeSchema.optional(),
      timer: TimerSchema.optional(),
      /** De cuándo es ese plazo, o su ausencia. */
      timerAt: IsoDateTimeSchema.optional(),
      /** De cuándo es cada parte: quien tiene un grupo viejo se pone al día con ellas (R3B-01). */
      stamps: GroupStampsSchema.optional(),
    })
    .strict(),
  /** Un miembro cambia su propia etiqueta; null la quita. */
  z
    .object({ ...inGroup, kind: z.literal('groupLabel'), label: GroupLabelSchema.nullable() })
    .strict(),
  z.object({ ...inGroup, kind: z.literal('groupLeave') }).strict(),
  /**
   * «No conozco este grupo»: un móvil recién estrenado recibe un mensaje de un grupo suyo y pide el
   * estado a quien lo ha mandado, que contesta con `group` si le consta como miembro.
   */
  z.object({ ...inGroup, kind: z.literal('groupRequest') }).strict(),
  /** Activa o quita los mensajes temporales de la conversación. */
  z.object({ ...envelope, kind: z.literal('timer'), seconds: TimerSchema.nullable() }).strict(),
  /**
   * Llamada (MSG-17): invitar con la clave de cifrado de los medios, pasar la clave a quien entra
   * por un enlace, rechazar, comunicar que se está en otra o terminar.
   */
  z
    .object({
      ...envelope,
      kind: z.literal('call'),
      callId: IdSchema,
      action: CallActionSchema,
      video: z.boolean(),
      key: CallKeySchema.optional(),
    })
    .strict(),
  /** Lo decidido en un móvil, para los otros de la misma cuenta. De otra persona no vale (R3B-06). */
  z
    .object({
      ...envelope,
      kind: z.literal('own'),
      action: z.enum(['read', 'accepted', 'declined', 'opened']),
      peerId: IdSchema,
      targetIds: z.array(IdSchema).max(500).optional(),
    })
    .strict(),
  /** Confirmación de lectura, solo si los dos la tienen activada (MSG-34). */
  z
    .object({ ...envelope, kind: z.literal('read'), targetIds: z.array(IdSchema).min(1).max(500) })
    .strict(),
]);
export type ChatContent = z.infer<typeof ChatContentSchema>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Contenido sin la cabecera común: lo que decide quien escribe. */
export type ChatBody = DistributiveOmit<ChatContent, keyof typeof envelope>;

/**
 * Denuncia desde el chat (MSG-40). El servidor no puede leer los chats: quien denuncia elige
 * enviar el texto de los últimos mensajes de esa persona como prueba.
 */
export const ReportReasonSchema = z.enum(['spam', 'harassment', 'scam', 'explicit', 'other']);
export type ReportReason = z.infer<typeof ReportReasonSchema>;
export const MAX_REPORT_MESSAGES = 5;
export const MAX_REPORT_TEXT = 4096;
export const ReportRequestSchema = z
  .object({
    accountId: IdSchema,
    reason: ReportReasonSchema,
    messages: z
      .array(
        z
          .object({ sentAt: IsoDateTimeSchema, text: z.string().min(1).max(MAX_REPORT_TEXT) })
          .strict(),
      )
      .max(MAX_REPORT_MESSAGES),
  })
  .strict();
export type ReportRequest = z.infer<typeof ReportRequestSchema>;
/** Respuesta de un alta (denuncia, sala de llamada): solo el id. */
export const CreatedResponseSchema = z.object({ id: IdSchema }).strict();

/** Pase para entrar en una sala del servidor de llamadas (MSG-17). */
export const CallJoinResponseSchema = z.object({ url: z.url(), token: z.string().min(1) }).strict();
export type CallJoinResponse = z.infer<typeof CallJoinResponseSchema>;

import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { ModeKeySchema } from './privacy';

/**
 * Mensajería cifrada de extremo a extremo (MSG-01, SEC-17, SEC-18). El servidor solo guarda claves
 * públicas y sobres cifrados que no puede abrir: ni el texto ni el modo de la conversación.
 */

const base64 = (maxChars: number) => z.base64().min(1).max(maxChars);
const KeyIdSchema = z.number().int().min(1).max(0xffffff);

export const PreKeySchema = z.object({ keyId: KeyIdSchema, publicKey: base64(64) }).strict();
export const SignedPreKeySchema = PreKeySchema.extend({ signature: base64(128) }).strict();
/** Clave poscuántica (ML-KEM 1024): unos 1570 bytes. */
export const KyberPreKeySchema = z
  .object({ keyId: KeyIdSchema, publicKey: base64(2200), signature: base64(128) })
  .strict();

export const MAX_PREKEYS_PER_UPLOAD = 100;
/** Por debajo de este número de prekeys el cliente sube más. */
export const PREKEY_REFILL_THRESHOLD = 20;

export const RegisterDeviceRequestSchema = z
  .object({
    registrationId: z.number().int().min(1).max(16380),
    identityKey: base64(64),
    signedPreKey: SignedPreKeySchema,
    lastResortKyberPreKey: KyberPreKeySchema,
    preKeys: z.array(PreKeySchema).max(MAX_PREKEYS_PER_UPLOAD),
    kyberPreKeys: z.array(KyberPreKeySchema).max(MAX_PREKEYS_PER_UPLOAD),
  })
  .strict();
export type RegisterDeviceRequest = z.infer<typeof RegisterDeviceRequestSchema>;
export const RegisterDeviceResponseSchema = z
  .object({ deviceId: z.number().int().min(1) })
  .strict();

export const UploadPreKeysRequestSchema = z
  .object({
    signedPreKey: SignedPreKeySchema.optional(),
    preKeys: z.array(PreKeySchema).max(MAX_PREKEYS_PER_UPLOAD),
    kyberPreKeys: z.array(KyberPreKeySchema).max(MAX_PREKEYS_PER_UPLOAD),
  })
  .strict();
export type UploadPreKeysRequest = z.infer<typeof UploadPreKeysRequestSchema>;
export const PreKeyCountResponseSchema = z
  .object({ preKeys: z.number().int(), kyberPreKeys: z.number().int() })
  .strict();

export const DeviceBundleSchema = z
  .object({
    deviceId: z.number().int().min(1),
    registrationId: z.number().int(),
    identityKey: base64(64),
    signedPreKey: SignedPreKeySchema,
    kyberPreKey: KyberPreKeySchema,
    preKey: PreKeySchema.optional(),
  })
  .strict();
export type DeviceBundleDto = z.infer<typeof DeviceBundleSchema>;
export const AccountBundlesResponseSchema = z
  .object({ accountId: IdSchema, devices: z.array(DeviceBundleSchema) })
  .strict();
export type AccountBundles = z.infer<typeof AccountBundlesResponseSchema>;

/** Un mensaje cifrado cabe en 64 KiB; los archivos van aparte (MSG-09). */
export const MAX_ENVELOPE_CHARS = 90_000;
export const EnvelopeTypeSchema = z.enum(['prekey', 'whisper']);
export const OutgoingEnvelopeSchema = z
  .object({
    deviceId: z.number().int().min(1),
    registrationId: z.number().int(),
    type: EnvelopeTypeSchema,
    body: base64(MAX_ENVELOPE_CHARS),
  })
  .strict();
export const SendMessageRequestSchema = z
  .object({
    recipientId: IdSchema,
    /** Un sobre por cada dispositivo del destinatario, ni más ni menos. */
    envelopes: z.array(OutgoingEnvelopeSchema).min(1).max(20),
  })
  .strict();
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;
export const SendMessageResponseSchema = z.object({ serverTimestamp: IsoDateTimeSchema }).strict();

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
export const AttachmentUploadResponseSchema = z.object({ id: IdSchema }).strict();
export type AttachmentUploadResponse = z.infer<typeof AttachmentUploadResponseSchema>;

/**
 * Contenido que viaja cifrado entre dispositivos. El receptor lo valida como cualquier entrada
 * no fiable antes de guardarlo o mostrarlo.
 */
export const MAX_TEXT_LENGTH = 65_536;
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
export type SharedContact = z.infer<typeof SharedContactSchema>;

const envelope = {
  v: z.literal(1),
  id: IdSchema,
  sentAt: IsoDateTimeSchema,
  mode: ModeKeySchema,
  /** En los sobres a nuestros otros dispositivos, con quién es la conversación. */
  conversationWith: IdSchema.optional(),
};
/** Mensajes que se ven en el chat: se pueden responder y reenviar. */
const visible = { ...envelope, replyTo: IdSchema.optional(), forwarded: z.boolean().optional() };

export const ChatContentSchema = z.discriminatedUnion('kind', [
  z.object({ ...visible, kind: z.literal('text'), text: TextSchema }).strict(),
  z
    .object({
      ...visible,
      kind: z.literal('attachment'),
      attachment: AttachmentPointerSchema,
      caption: TextSchema.optional(),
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
]);
export type ChatContent = z.infer<typeof ChatContentSchema>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Contenido sin la cabecera común: lo que decide quien escribe. */
export type ChatBody = DistributiveOmit<ChatContent, keyof typeof envelope>;

import {
  AttachmentPointerSchema,
  IdSchema,
  IsoDateTimeSchema,
  MAX_TEXT_LENGTH,
  ModeKeySchema,
  REACTIONS,
  SharedContactSchema,
  type ModeKey,
} from '@lumen/contracts';
import { MemoryDeviceStore, type DeviceStore } from '@lumen/messaging/client';
import { z } from 'zod';

const TextSchema = z.string().max(MAX_TEXT_LENGTH);

/** Lo que se ve de un mensaje. Un mensaje borrado para todos se queda sin cuerpo. */
export const MessageBodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: TextSchema }).strict(),
  z
    .object({
      kind: z.literal('attachment'),
      attachment: AttachmentPointerSchema,
      caption: TextSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal('contact'), contact: SharedContactSchema }).strict(),
  z.object({ kind: z.literal('deleted') }).strict(),
]);
export type MessageBody = z.infer<typeof MessageBodySchema>;

/**
 * Mensaje guardado en el móvil. El servidor no conserva nada tras la entrega. El esquema valida
 * también lo que vuelve de una copia de seguridad.
 */
export const StoredMessageSchema = z
  .object({
    id: IdSchema,
    /** Con quién es la conversación. */
    peerId: IdSchema,
    mode: ModeKeySchema,
    mine: z.boolean(),
    sentAt: IsoDateTimeSchema,
    read: z.boolean(),
    body: MessageBodySchema,
    replyTo: IdSchema.optional(),
    forwarded: z.boolean().optional(),
    editedAt: IsoDateTimeSchema.optional(),
    /** Reacciones por cuenta. */
    reactions: z.record(IdSchema, z.enum(REACTIONS)),
    /** Transcripción de una nota de voz, hecha en este móvil (MSG-04). */
    transcript: TextSchema.optional(),
  })
  .strict();
export type StoredMessage = z.infer<typeof StoredMessageSchema>;

export interface Conversation {
  peerId: string;
  mode: ModeKey;
  last: StoredMessage;
  unread: number;
}

/** Historial local de chats. Cada modo tiene su bandeja (NUC-10). */
export interface ChatStore {
  /** Guarda mensajes nuevos; si un id ya existe, se ignora (llegadas repetidas). */
  saveMessages(messages: StoredMessage[]): Promise<void>;
  /** Sustituye un mensaje que ya existe (reacciones, ediciones, borrados, transcripciones). */
  updateMessage(message: StoredMessage): Promise<void>;
  getMessage(id: string): Promise<StoredMessage | null>;
  listMessages(mode: ModeKey, peerId?: string): Promise<StoredMessage[]>;
  allMessages(): Promise<StoredMessage[]>;
  markRead(mode: ModeKey, peerId: string): Promise<void>;
}

export type MessagingStore = DeviceStore & ChatStore;

const bySentAt = (a: StoredMessage, b: StoredMessage) => a.sentAt.localeCompare(b.sentAt);

/** Una fila por conversación, la más reciente primero. */
export function summarize(messages: StoredMessage[]): Conversation[] {
  const byPeer = new Map<string, Conversation>();
  for (const m of [...messages].sort(bySentAt)) {
    const current = byPeer.get(m.peerId);
    const unread = (current?.unread ?? 0) + (m.mine || m.read ? 0 : 1);
    byPeer.set(m.peerId, { peerId: m.peerId, mode: m.mode, last: m, unread });
  }
  return [...byPeer.values()].sort((a, b) => bySentAt(b.last, a.last));
}

/** Almacén en memoria: pruebas. */
export class MemoryMessagingStore extends MemoryDeviceStore implements ChatStore {
  private messages = new Map<string, StoredMessage>();

  async saveMessages(messages: StoredMessage[]) {
    for (const m of messages)
      if (!this.messages.has(m.id)) this.messages.set(m.id, structuredClone(m));
  }

  async updateMessage(message: StoredMessage) {
    this.messages.set(message.id, structuredClone(message));
  }

  async getMessage(id: string) {
    const m = this.messages.get(id);
    return m ? structuredClone(m) : null;
  }

  async listMessages(mode: ModeKey, peerId?: string) {
    return [...this.messages.values()]
      .filter((m) => m.mode === mode && (peerId === undefined || m.peerId === peerId))
      .sort(bySentAt)
      .map((m) => structuredClone(m));
  }

  async allMessages() {
    return [...this.messages.values()].sort(bySentAt).map((m) => structuredClone(m));
  }

  async markRead(mode: ModeKey, peerId: string) {
    for (const m of this.messages.values())
      if (m.mode === mode && m.peerId === peerId) m.read = true;
  }
}

import {
  AttachmentPointerSchema,
  EventSchema,
  FREQUENTLY_FORWARDED,
  GroupStateSchema,
  MAX_POLL_OPTIONS,
  PollSchema,
  RsvpSchema,
  IdSchema,
  IsoDateTimeSchema,
  MAX_TEXT_LENGTH,
  ModeKeySchema,
  REACTIONS,
  SharedContactSchema,
  TimerSchema,
  type AttachmentType,
  type ChatContent,
  type ModeKey,
} from '@lumen/contracts';
import { MemoryDeviceStore, type DeviceStore } from '@lumen/messaging/client';
import { z } from 'zod';

const TextSchema = z.string().max(MAX_TEXT_LENGTH);

/** Lo que se ve de un mensaje. Un mensaje borrado para todos se queda sin cuerpo. */
export const MessageBodySchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('text'), text: TextSchema, mentions: z.array(IdSchema).optional() })
    .strict(),
  z
    .object({
      kind: z.literal('attachment'),
      attachment: AttachmentPointerSchema,
      caption: TextSchema.optional(),
      viewOnce: z.boolean().optional(),
    })
    .strict(),
  /** Foto o vídeo de una sola vez que ya se abrió: el archivo se ha borrado (MSG-05). */
  z.object({ kind: z.literal('opened'), type: AttachmentPointerSchema.shape.type }).strict(),
  z.object({ kind: z.literal('contact'), contact: SharedContactSchema }).strict(),
  z.object({ kind: z.literal('poll'), poll: PollSchema }).strict(),
  z.object({ kind: z.literal('event'), event: EventSchema }).strict(),
  z.object({ kind: z.literal('deleted') }).strict(),
  /** Aviso del grupo: quién lo creó, añadió, quitó o salió. */
  z
    .object({
      kind: z.literal('system'),
      event: z.enum([
        'created',
        'added',
        'removed',
        'left',
        'renamed',
        'promoted',
        'demoted',
        'timer',
      ]),
      actorId: IdSchema,
      targetIds: z.array(IdSchema),
      /** Plazo nuevo de los mensajes temporales (evento `timer`); null si se desactivan. */
      timer: TimerSchema.nullable().optional(),
    })
    .strict(),
]);
export type MessageBody = z.infer<typeof MessageBodySchema>;

/**
 * Mensaje guardado en el móvil. El servidor no conserva nada tras la entrega. El esquema valida
 * también lo que vuelve de una copia de seguridad.
 */
export const StoredMessageSchema = z
  .object({
    id: IdSchema,
    /** Con quién es la conversación: el contacto o el grupo. */
    peerId: IdSchema,
    /** Quién lo escribió. */
    senderId: IdSchema,
    mode: ModeKeySchema,
    mine: z.boolean(),
    sentAt: IsoDateTimeSchema,
    read: z.boolean(),
    body: MessageBodySchema,
    replyTo: IdSchema.optional(),
    /** Veces que se ha reenviado (MSG-41). */
    forwarded: z.number().int().min(1).optional(),
    /** Mensaje temporal: cuándo se borra para los dos (MSG-06). */
    expiresAt: IsoDateTimeSchema.optional(),
    /** Cuándo lo leyó el contacto, si los dos tienen las confirmaciones activadas (MSG-34). */
    readAt: IsoDateTimeSchema.optional(),
    editedAt: IsoDateTimeSchema.optional(),
    /** Reacciones por cuenta. */
    reactions: z.record(IdSchema, z.enum(REACTIONS)),
    /** Transcripción de una nota de voz, hecha en este móvil (MSG-04). */
    transcript: TextSchema.optional(),
    /** Votos de una encuesta por cuenta (MSG-13). */
    votes: z
      .record(
        IdSchema,
        z.array(
          z
            .number()
            .int()
            .min(0)
            .max(MAX_POLL_OPTIONS - 1),
        ),
      )
      .optional(),
    /** Asistencia a un evento por cuenta (MSG-14). */
    rsvps: z.record(IdSchema, RsvpSchema).optional(),
  })
  .strict();
export type StoredMessage = z.infer<typeof StoredMessageSchema>;

/** Mensaje con un tipo de contenido concreto. */
export type WithBody<K extends MessageBody['kind']> = StoredMessage & {
  body: Extract<MessageBody, { kind: K }>;
};
export const hasBody = <K extends MessageBody['kind']>(
  m: StoredMessage,
  kind: K,
): m is WithBody<K> => m.body.kind === kind;

/** Grupo guardado en el móvil; `left` si ya no somos miembros (solo lectura). */
export const GroupRecordSchema = GroupStateSchema.extend({
  mode: ModeKeySchema,
  left: z.boolean(),
  /** Mensaje que dejó el grupo así: desempata dos cambios hechos a la vez (ROB-16). */
  changeId: IdSchema.optional(),
}).strict();
export type GroupRecord = z.infer<typeof GroupRecordSchema>;

/**
 * Ajustes de una conversación. `accepted` es falso en las solicitudes de desconocidos (MSG-33):
 * no se les confirma la lectura hasta aceptarlas. `hidden` la esconde tras el código (MSG-07).
 */
export const ChatSettingsSchema = z
  .object({
    peerId: IdSchema,
    timer: TimerSchema.nullable(),
    hidden: z.boolean(),
    accepted: z.boolean(),
  })
  .strict();
export type ChatSettings = z.infer<typeof ChatSettingsSchema>;
export const defaultChatSettings = (peerId: string): ChatSettings => ({
  peerId,
  timer: null,
  hidden: false,
  accepted: true,
});

/** Lo que puede esperar a salir. Muy por encima de lo que alguien escribe en un vuelo largo. */
export const OUTBOX_MAX = 1000;

/** Archivo elegido en el móvil, antes de cifrarlo. */
export interface OutgoingFile {
  uri: string;
  type: AttachmentType;
  mime: string;
  name?: string;
  width?: number;
  height?: number;
  durationMs?: number;
}

/**
 * Contenido que aún no ha salido del móvil. Se guarda antes de enviarlo y se borra al confirmarse:
 * cerrar la app a medias no pierde nada, y repetirlo lleva siempre el mismo id.
 */
export interface Outgoing {
  /** El del contenido. */
  id: string;
  seq: number;
  peerId: string;
  content: ChatContent;
  /** Adjunto sin subir todavía: el puntero del contenido se completa al subirlo. */
  file?: OutgoingFile;
  /** En un grupo, los miembros a los que falta mandárselo. */
  waiting?: string[];
  /** Ya se ve en el historial de este móvil (una reacción sin conexión, un envío a medias). */
  applied?: true;
  /** El servidor lo rechazó: no se reintenta solo. */
  failed?: true;
}

/** Algo que llegó antes que el mensaje o el grupo al que se refiere: se aplica cuando llegue. */
export interface Held {
  id: string;
  targetId: string;
  senderId: string;
  peerId: string;
  content: ChatContent;
}
export const HELD_MAX = 500;

/**
 * Lo que va en la copia cifrada. Los grupos solo existen en los móviles: sin ellos, tras reinstalar
 * no se podría leer ningún mensaje suyo. Y sin los ajustes, lo oculto saldría a la vista.
 */
export const HistorySchema = z
  .object({
    messages: z.array(StoredMessageSchema),
    groups: z.array(GroupRecordSchema),
    chats: z.array(ChatSettingsSchema),
    /** Hash Argon2id del código de los chats ocultos. */
    secretCode: z.string().optional(),
  })
  .strict();
export type History = z.infer<typeof HistorySchema>;

/** Preferencias de privacidad del chat en este móvil (MSG-07, MSG-34). */
export const PreferencesSchema = z
  .object({
    readReceipts: z.boolean(),
    /** Hash Argon2id del código secreto, nunca el código. */
    secretCode: z.string().optional(),
    /** Lo que se estaba escribiendo en cada chat al salir de él. */
    drafts: z.record(IdSchema, TextSchema).optional(),
    /** Contactos con un aviso de «mensaje que no se pudo leer» aún sin cerrar (ROB-65). */
    unreadableFrom: z.array(IdSchema).max(500).optional(),
    /** Contactos con un dispositivo nuevo del que aún no se ha avisado (SEG-44). */
    newDeviceOf: z.array(IdSchema).max(500).optional(),
  })
  .strict();
export type Preferences = z.infer<typeof PreferencesSchema>;
export const DEFAULT_PREFERENCES: Preferences = { readReceipts: true };

/** Llamada del historial (MSG-18). `peerId` es el contacto, el grupo o, en un enlace, la sala. */
export const CallRecordSchema = z
  .object({
    id: IdSchema,
    peerId: IdSchema,
    mode: ModeKeySchema,
    video: z.boolean(),
    direction: z.enum(['incoming', 'outgoing']),
    outcome: z.enum(['answered', 'missed', 'declined', 'unanswered', 'link']),
    startedAt: IsoDateTimeSchema,
    /** Cuándo se empezó a hablar: el timbre no cuenta. */
    connectedAt: IsoDateTimeSchema.optional(),
    endedAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type CallRecord = z.infer<typeof CallRecordSchema>;

export interface Conversation {
  peerId: string;
  mode: ModeKey;
  last: StoredMessage;
  unread: number;
  /** El último mensaje aún no ha salido de este móvil. */
  pending?: true;
}

/** Un mensaje propio que aún no ha salido, como se ve en su chat. */
export interface PendingMessage {
  message: StoredMessage;
  /** El archivo sigue en este móvil: se enseña desde aquí. */
  localUri?: string;
  /** El servidor lo rechazó: hay que decidir si se repite. */
  failed: boolean;
}

/** Historial local de chats. Cada modo tiene su bandeja (NUC-10). */
export interface ChatStore {
  /** Guarda mensajes nuevos; si un id ya existe, se ignora (llegadas repetidas). */
  saveMessages(messages: StoredMessage[]): Promise<void>;
  /** Sustituye un mensaje que ya existe (reacciones, ediciones, borrados, transcripciones). */
  updateMessage(message: StoredMessage): Promise<void>;
  getMessage(id: string): Promise<StoredMessage | null>;
  listMessages(mode: ModeKey, peerId?: string): Promise<StoredMessage[]>;
  /** Los últimos `limit` mensajes de un chat, en orden: el historial no se lee entero para abrirlo. */
  recentMessages(mode: ModeKey, peerId: string, limit: number): Promise<StoredMessage[]>;
  /** Una fila por conversación, la más reciente primero, sin leer el historial. */
  listConversations(mode: ModeKey): Promise<Conversation[]>;
  /** Mensajes temporales cuyo plazo ha pasado. */
  expiredMessages(now: string): Promise<StoredMessage[]>;
  allMessages(): Promise<StoredMessage[]>;
  /** Marca el chat como leído y devuelve los mensajes que estaban sin leer. */
  markRead(mode: ModeKey, peerId: string): Promise<StoredMessage[]>;
  /** Borra mensajes del móvil (temporales caducados, solicitudes rechazadas). */
  deleteMessages(ids: string[]): Promise<void>;
  saveGroup(group: GroupRecord): Promise<void>;
  getGroup(id: string): Promise<GroupRecord | null>;
  getChat(peerId: string): Promise<ChatSettings | null>;
  saveChat(settings: ChatSettings): Promise<void>;
  listChats(): Promise<ChatSettings[]>;
  listGroups(): Promise<GroupRecord[]>;
  /** Lo que está por salir, en el orden en que se escribió. */
  listOutgoing(): Promise<Outgoing[]>;
  saveOutgoing(item: Outgoing): Promise<void>;
  deleteOutgoing(id: string): Promise<void>;
  /** Guarda lo que ha llegado antes de tiempo; de lo más antiguo sobra lo que pase de `HELD_MAX`. */
  hold(item: Held): Promise<void>;
  /** Saca lo que esperaba a ese mensaje o grupo, en orden de llegada. */
  takeHeld(targetId: string): Promise<Held[]>;
  loadPreferences(): Promise<Preferences>;
  savePreferences(preferences: Preferences): Promise<void>;
  /** Guarda o actualiza una llamada del historial. */
  saveCall(call: CallRecord): Promise<void>;
  /** Historial de llamadas, la más reciente primero. */
  listCalls(): Promise<CallRecord[]>;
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
  private groups = new Map<string, GroupRecord>();
  private chats = new Map<string, ChatSettings>();
  private calls = new Map<string, CallRecord>();
  private outgoing = new Map<string, Outgoing>();
  private held: Held[] = [];
  private preferences = DEFAULT_PREFERENCES;

  async listGroups() {
    return [...this.groups.values()].map((g) => structuredClone(g));
  }

  async listOutgoing() {
    return [...this.outgoing.values()]
      .sort((a, b) => a.seq - b.seq)
      .map((item) => structuredClone(item));
  }

  async saveOutgoing(item: Outgoing) {
    this.outgoing.set(item.id, structuredClone(item));
  }

  async deleteOutgoing(id: string) {
    this.outgoing.delete(id);
  }

  async hold(item: Held) {
    this.held = [...this.held.filter((h) => h.id !== item.id), item].slice(-HELD_MAX);
  }

  async takeHeld(targetId: string) {
    const found = this.held.filter((h) => h.targetId === targetId);
    this.held = this.held.filter((h) => h.targetId !== targetId);
    return found;
  }

  async saveCall(call: CallRecord) {
    this.calls.set(call.id, { ...call });
  }

  async listCalls() {
    return [...this.calls.values()]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((c) => ({ ...c }));
  }

  async deleteMessages(ids: string[]) {
    ids.forEach((id) => this.messages.delete(id));
  }

  async getChat(peerId: string) {
    const c = this.chats.get(peerId);
    return c ? { ...c } : null;
  }

  async saveChat(settings: ChatSettings) {
    this.chats.set(settings.peerId, { ...settings });
  }

  async listChats() {
    return [...this.chats.values()].map((c) => ({ ...c }));
  }

  async loadPreferences() {
    return { ...this.preferences };
  }

  async savePreferences(preferences: Preferences) {
    this.preferences = { ...preferences };
  }

  async saveGroup(group: GroupRecord) {
    this.groups.set(group.id, structuredClone(group));
  }

  async getGroup(id: string) {
    const g = this.groups.get(id);
    return g ? structuredClone(g) : null;
  }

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
    const unread = (await this.listMessages(mode, peerId)).filter((m) => !m.read);
    for (const { id } of unread) this.messages.get(id)!.read = true;
    return unread.map((m) => ({ ...m, read: true }));
  }

  async recentMessages(mode: ModeKey, peerId: string, limit: number) {
    return (await this.listMessages(mode, peerId)).slice(-limit);
  }

  async listConversations(mode: ModeKey) {
    return summarize(await this.listMessages(mode));
  }

  async expiredMessages(now: string) {
    return (await this.allMessages()).filter((m) => m.expiresAt && m.expiresAt <= now);
  }
}

/** Chats a los que se puede reenviar un mensaje de una vez (MSG-41). */
export const forwardLimit = (m: StoredMessage) =>
  (m.forwarded ?? 0) >= FREQUENTLY_FORWARDED ? 1 : 5;
/** Lo de una sola vez no se reenvía ni se copia (MSG-05). */
export const isViewOnce = (m: StoredMessage) =>
  m.body.kind === 'opened' || (m.body.kind === 'attachment' && !!m.body.viewOnce);

import type { ModeKey } from '@lumen/contracts';
import { MemoryDeviceStore, type DeviceStore } from '@lumen/messaging/client';

/** Mensaje guardado en el móvil. El servidor no conserva nada tras la entrega. */
export interface StoredMessage {
  id: string;
  /** Con quién es la conversación. */
  peerId: string;
  mode: ModeKey;
  mine: boolean;
  text: string;
  sentAt: string;
  read: boolean;
}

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

/** Almacén en memoria: pruebas y navegador, donde no hay chat cifrado persistente. */
export class MemoryMessagingStore extends MemoryDeviceStore implements ChatStore {
  private messages = new Map<string, StoredMessage>();

  async saveMessages(messages: StoredMessage[]) {
    for (const m of messages) if (!this.messages.has(m.id)) this.messages.set(m.id, { ...m });
  }

  async listMessages(mode: ModeKey, peerId?: string) {
    return [...this.messages.values()]
      .filter((m) => m.mode === mode && (peerId === undefined || m.peerId === peerId))
      .sort(bySentAt);
  }

  async allMessages() {
    return [...this.messages.values()].sort(bySentAt);
  }

  async markRead(mode: ModeKey, peerId: string) {
    for (const m of this.messages.values())
      if (m.mode === mode && m.peerId === peerId) m.read = true;
  }
}

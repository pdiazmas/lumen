import {
  EDIT_WINDOW_MS,
  type AttachmentPointer,
  type ChatBody,
  type ChatContent,
  type ModeKey,
  type PublicProfile,
  type ReactionEmoji,
} from '@lumen/contracts';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import type { SignalEngine } from '@lumen/crypto/engine';
import { MessagingClient, type MessagingApi } from '@lumen/messaging/client';
import type { AttachmentFiles } from './attachments';
import { summarize, type Conversation, type MessagingStore, type StoredMessage } from './store';

export interface RuntimeDeps {
  accountId: string;
  engine: SignalEngine;
  api: MessagingApi;
  store: MessagingStore;
  files: AttachmentFiles;
  profiles: (accountId: string) => Promise<PublicProfile>;
  now?: () => Date;
}

/** Archivo elegido en el móvil, antes de cifrarlo. */
export interface OutgoingFile {
  uri: string;
  type: AttachmentPointer['type'];
  mime: string;
  name?: string;
  width?: number;
  height?: number;
  durationMs?: number;
}

/**
 * Mensajería de la cuenta abierta en este móvil: cifra, envía, recibe y guarda el historial local.
 * Las reacciones, ediciones y borrados viajan como mensajes cifrados y se aplican igual al enviar
 * que al recibir. Las pantallas se suscriben para repintar cuando algo cambia.
 */
export class MessagingRuntime {
  readonly accountId: string;
  private readonly client: MessagingClient;
  private readonly listeners = new Set<() => void>();
  private readonly profileCache = new Map<string, Promise<PublicProfile>>();
  private syncing: Promise<void> | null = null;
  /** Sube con cada cambio: las pantallas lo usan para saber cuándo releer. */
  version = 0;
  /** Contactos con identidad nueva: no se les escribe hasta que el usuario lo acepte (SEC-17). */
  readonly identityChanges = new Set<string>();

  constructor(private readonly deps: RuntimeDeps) {
    this.accountId = deps.accountId;
    this.client = new MessagingClient(deps.accountId, deps.engine, deps.api, deps.store);
  }

  async start(): Promise<void> {
    await initCrypto();
    await this.client.start();
    await this.sync();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Descarga lo pendiente. Si ya hay una descarga en marcha, espera a esa. */
  sync(): Promise<void> {
    this.syncing ??= this.fetchAll().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  /** Envía cualquier contenido y lo aplica en local como si hubiera llegado. */
  async send(peerId: string, mode: ModeKey, body: ChatBody): Promise<void> {
    const now = this.now();
    const content = {
      ...body,
      v: 1,
      id: uuidv7(now.getTime()),
      sentAt: now.toISOString(),
      mode,
    } as ChatContent;
    await this.client.send(peerId, content);
    await this.apply(this.accountId, peerId, content);
  }

  sendText = (peerId: string, mode: ModeKey, text: string, replyTo?: string) =>
    this.send(peerId, mode, { kind: 'text', text, ...(replyTo ? { replyTo } : {}) });

  async sendFile(
    peerId: string,
    mode: ModeKey,
    file: OutgoingFile,
    caption?: string,
  ): Promise<void> {
    const { uri, ...meta } = file;
    const uploaded = await this.deps.files.upload(uri);
    const attachment: AttachmentPointer = {
      ...meta,
      id: uploaded.id,
      key: uploaded.key,
      size: uploaded.size,
    };
    await this.send(peerId, mode, {
      kind: 'attachment',
      attachment,
      ...(caption ? { caption } : {}),
    });
  }

  react = (m: StoredMessage, emoji: ReactionEmoji | null) =>
    this.send(m.peerId, m.mode, { kind: 'reaction', targetId: m.id, emoji });

  edit = (m: StoredMessage, text: string) =>
    this.send(m.peerId, m.mode, { kind: 'edit', targetId: m.id, text });

  remove = (m: StoredMessage) => this.send(m.peerId, m.mode, { kind: 'delete', targetId: m.id });

  /** Reenvía el contenido tal cual, marcado como reenviado (MSG-10). Los adjuntos no se vuelven a subir. */
  async forward(m: StoredMessage, toPeerId: string): Promise<void> {
    if (m.body.kind === 'deleted') return;
    await this.send(toPeerId, m.mode, { ...m.body, forwarded: true });
  }

  canEdit = (m: StoredMessage) =>
    m.mine &&
    m.body.kind === 'text' &&
    this.now().getTime() - Date.parse(m.sentAt) <= EDIT_WINDOW_MS;

  conversations = async (mode: ModeKey): Promise<Conversation[]> =>
    summarize(await this.deps.store.listMessages(mode));

  thread = (mode: ModeKey, peerId: string): Promise<StoredMessage[]> =>
    this.deps.store.listMessages(mode, peerId);

  message = (id: string) => this.deps.store.getMessage(id);

  async markRead(mode: ModeKey, peerId: string): Promise<void> {
    await this.deps.store.markRead(mode, peerId);
    this.notify();
  }

  /** Abre un adjunto: lo baja y lo descifra la primera vez. */
  openAttachment = (pointer: AttachmentPointer) => this.deps.files.download(pointer);

  async saveTranscript(m: StoredMessage, transcript: string): Promise<void> {
    await this.deps.store.updateMessage({ ...m, transcript });
    this.notify();
  }

  allMessages = (): Promise<StoredMessage[]> => this.deps.store.allMessages();

  /** Recupera el historial de una copia: lo que ya existe no se duplica. */
  async restore(messages: StoredMessage[]): Promise<void> {
    await this.deps.store.saveMessages(messages);
    this.notify();
  }

  profile(accountId: string): Promise<PublicProfile> {
    let cached = this.profileCache.get(accountId);
    if (!cached) {
      cached = this.deps.profiles(accountId);
      cached.catch(() => this.profileCache.delete(accountId));
      this.profileCache.set(accountId, cached);
    }
    return cached;
  }

  safetyNumber = (peerId: string) => this.client.safetyNumber(peerId);
  matchesScanned = (peerId: string, scanned: string) => this.client.matchesScanned(peerId, scanned);

  async acceptIdentity(peerId: string): Promise<void> {
    await this.client.acceptIdentity(peerId);
    this.identityChanges.delete(peerId);
    this.notify();
  }

  private async fetchAll() {
    const { messages, identityChanges } = await this.client.fetch();
    identityChanges.forEach((id) => this.identityChanges.add(id));
    for (const { senderId, content } of messages) {
      const peerId =
        senderId === this.accountId ? (content.conversationWith ?? senderId) : senderId;
      await this.apply(senderId, peerId, content);
    }
    if (identityChanges.length) this.notify();
  }

  /** Aplica un contenido, propio o ajeno, al historial local. */
  private async apply(senderId: string, peerId: string, content: ChatContent) {
    const mine = senderId === this.accountId;
    switch (content.kind) {
      case 'reaction':
        return this.updateTarget(content.targetId, peerId, (m) => {
          const reactions = { ...m.reactions };
          if (content.emoji) reactions[senderId] = content.emoji;
          else delete reactions[senderId];
          return { ...m, reactions };
        });
      case 'edit':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.mine === mine &&
          m.body.kind === 'text' &&
          Date.parse(content.sentAt) - Date.parse(m.sentAt) <= EDIT_WINDOW_MS
            ? { ...m, body: { kind: 'text', text: content.text }, editedAt: content.sentAt }
            : null,
        );
      case 'delete':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.mine === mine
            ? { ...m, body: { kind: 'deleted' }, reactions: {}, transcript: undefined }
            : null,
        );
      default: {
        const {
          v: _v,
          id,
          sentAt,
          mode,
          conversationWith: _c,
          replyTo,
          forwarded,
          ...body
        } = content;
        await this.deps.store.saveMessages([
          {
            id,
            peerId,
            mode,
            mine,
            sentAt,
            read: mine,
            body,
            reactions: {},
            ...(replyTo ? { replyTo } : {}),
            ...(forwarded ? { forwarded } : {}),
          },
        ]);
        this.notify();
      }
    }
  }

  /**
   * Solo se cambia un mensaje de la misma conversación; quien edita o borra tiene que ser su autor
   * (`change` devuelve null si no se cumple).
   */
  private async updateTarget(
    targetId: string,
    peerId: string,
    change: (m: StoredMessage) => StoredMessage | null,
  ) {
    const target = await this.deps.store.getMessage(targetId);
    if (!target || target.peerId !== peerId || target.body.kind === 'deleted') return;
    const next = change(target);
    if (!next) return;
    await this.deps.store.updateMessage(next);
    this.notify();
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  private notify() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}

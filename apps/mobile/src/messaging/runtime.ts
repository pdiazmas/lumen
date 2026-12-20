import type { ModeKey, PublicProfile } from '@lumen/contracts';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import type { SignalEngine } from '@lumen/crypto/engine';
import { MessagingClient, type MessagingApi, type ReceivedMessage } from '@lumen/messaging/client';
import { summarize, type Conversation, type MessagingStore, type StoredMessage } from './store';

export interface RuntimeDeps {
  accountId: string;
  engine: SignalEngine;
  api: MessagingApi;
  store: MessagingStore;
  profiles: (accountId: string) => Promise<PublicProfile>;
  now?: () => Date;
}

/**
 * Mensajería de la cuenta abierta en este móvil: cifra, envía, recibe y guarda el historial local.
 * Las pantallas se suscriben para repintar cuando algo cambia.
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

  async send(peerId: string, mode: ModeKey, text: string): Promise<void> {
    const now = (this.deps.now ?? (() => new Date()))();
    const content = {
      v: 1 as const,
      id: uuidv7(now.getTime()),
      sentAt: now.toISOString(),
      mode,
      kind: 'text' as const,
      text,
    };
    await this.client.send(peerId, content);
    await this.save([
      { id: content.id, peerId, mode, mine: true, text, sentAt: content.sentAt, read: true },
    ]);
  }

  conversations = async (mode: ModeKey): Promise<Conversation[]> =>
    summarize(await this.deps.store.listMessages(mode));

  thread = (mode: ModeKey, peerId: string): Promise<StoredMessage[]> =>
    this.deps.store.listMessages(mode, peerId);

  async markRead(mode: ModeKey, peerId: string): Promise<void> {
    await this.deps.store.markRead(mode, peerId);
    this.notify();
  }

  allMessages = (): Promise<StoredMessage[]> => this.deps.store.allMessages();

  /** Recupera el historial de una copia: lo que ya existe no se duplica. */
  async restore(messages: StoredMessage[]): Promise<void> {
    await this.save(messages);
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
    await this.save(messages.map((m) => this.toStored(m)));
    if (identityChanges.length) this.notify();
  }

  private toStored({ senderId, content }: ReceivedMessage): StoredMessage {
    const mine = senderId === this.accountId;
    return {
      id: content.id,
      peerId: mine ? (content.conversationWith ?? senderId) : senderId,
      mode: content.mode,
      mine,
      text: content.text,
      sentAt: content.sentAt,
      read: mine,
    };
  }

  private async save(messages: StoredMessage[]) {
    if (!messages.length) return;
    await this.deps.store.saveMessages(messages);
    this.notify();
  }

  private notify() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}

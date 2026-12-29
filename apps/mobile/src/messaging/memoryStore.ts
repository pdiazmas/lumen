import type { ModeKey } from '@lumen/contracts';
import type { RecordChanges } from '@lumen/crypto/engine';
import type { DeviceState } from '@lumen/messaging/client';
import {
  chatKey,
  DEFAULT_PREFERENCES,
  HELD_MAX,
  HELD_PER_SENDER,
  type CallRecord,
  type ChatSettings,
  type Conversation,
  type GroupRecord,
  type Held,
  type MessagingStore,
  type Outgoing,
  type Person,
  type Preferences,
  type StoredMessage,
} from './store';

interface Tables {
  device: DeviceState;
  records: string;
  messages: StoredMessage;
  groups: GroupRecord;
  chats: ChatSettings;
  calls: CallRecord;
  outgoing: Outgoing;
  held: Held;
  people: Person;
  preferences: Preferences;
}

/** Un cambio en una fila; sin valor, se borra. */
export type Change = {
  [T in keyof Tables]: { table: T; key: string; value: Tables[T] | null };
}[keyof Tables];

/** Clave de las tablas de una sola fila. */
const ONLY = '1';
const bySentAt = (a: StoredMessage, b: StoredMessage) => a.sentAt.localeCompare(b.sentAt);

/** Una fila por conversación, la más reciente primero. */
function summarize(messages: StoredMessage[]): Conversation[] {
  const byPeer = new Map<string, Conversation>();
  for (const m of messages) {
    const unread = (byPeer.get(m.peerId)?.unread ?? 0) + (m.mine || m.read ? 0 : 1);
    byPeer.set(m.peerId, { peerId: m.peerId, mode: m.mode, last: m, unread });
  }
  return [...byPeer.values()].sort((a, b) => bySentAt(b.last, a.last));
}

/**
 * La base de los chats en memoria: se comporta como la de SQLite. Es la de las pruebas y la que usa
 * el navegador, que además guarda cada cambio con `persist` antes de darlo por hecho.
 */
export class MemoryMessagingStore implements MessagingStore {
  /** Cada `Map` conserva el orden de llegada, como el `rowid` de SQLite. */
  private readonly tables: { [T in keyof Tables]: Map<string, Tables[T]> } = {
    device: new Map(),
    records: new Map(),
    messages: new Map(),
    groups: new Map(),
    chats: new Map(),
    calls: new Map(),
    outgoing: new Map(),
    held: new Map(),
    people: new Map(),
    preferences: new Map(),
  };
  private queue: Promise<unknown> = Promise.resolve();

  /** Guarda los cambios de una vez, todos o ninguno. Si falla, la memoria se queda como estaba. */
  protected async persist(_changes: Change[]): Promise<void> {}

  protected apply({ table, key, value }: Change): void {
    const rows = this.tables[table] as Map<string, unknown>;
    if (value === null) rows.delete(key);
    else rows.set(key, value);
  }

  /** Los cambios van uno detrás de otro: `plan` ve ya hechos los anteriores. */
  private change(plan: () => Change[]): Promise<void> {
    const next = this.queue.then(async () => {
      const changes = plan();
      if (!changes.length) return;
      await this.persist(changes);
      for (const change of changes) this.apply(change);
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Guarda una copia: quien la ha dado puede seguir cambiando la suya. */
  private put<T extends keyof Tables>(table: T, key: string, value: Tables[T]): Promise<void> {
    const change = { table, key, value: structuredClone(value) } as Change;
    return this.change(() => [change]);
  }

  private remove(table: keyof Tables, keys: string[]): Promise<void> {
    return this.change(() => keys.map((key) => ({ table, key, value: null })));
  }

  private get<T extends keyof Tables>(table: T, key: string): Tables[T] | null {
    return structuredClone((this.tables[table] as Map<string, Tables[T]>).get(key) ?? null);
  }

  private all<T extends keyof Tables>(table: T): Tables[T][] {
    return structuredClone([...(this.tables[table] as Map<string, Tables[T]>).values()]);
  }

  /** Los mensajes guardados, sin copiar, en orden. */
  private inOrder(accepts: (m: StoredMessage) => boolean): StoredMessage[] {
    return [...this.tables.messages.values()].filter(accepts).sort(bySentAt);
  }

  async close() {}

  async loadState() {
    return this.get('device', ONLY);
  }

  saveState(state: DeviceState) {
    return this.put('device', ONLY, state);
  }

  async loadRecords() {
    return Object.fromEntries(this.tables.records);
  }

  applyChanges(changes: RecordChanges) {
    const rows = Object.entries(changes).map(([key, value]): Change => ({
      table: 'records',
      key,
      value,
    }));
    return this.change(() => rows);
  }

  saveMessages(messages: StoredMessage[]) {
    const copies = structuredClone(messages);
    return this.change(() =>
      copies
        .filter((m) => !this.tables.messages.has(m.id))
        .map((value) => ({ table: 'messages', key: value.id, value })),
    );
  }

  updateMessage(message: StoredMessage) {
    const value = structuredClone(message);
    return this.change(() =>
      this.tables.messages.has(value.id) ? [{ table: 'messages', key: value.id, value }] : [],
    );
  }

  async getMessage(id: string) {
    return this.get('messages', id);
  }

  async listMessages(mode: ModeKey, peerId?: string) {
    return structuredClone(
      this.inOrder((m) => m.mode === mode && (peerId === undefined || m.peerId === peerId)),
    );
  }

  async allMessages() {
    return structuredClone(this.inOrder(() => true));
  }

  /** Sin copiar: un mensaje que no ha cambiado conserva su objeto y no se vuelve a pintar. */
  async recentMessages(mode: ModeKey, peerId: string, limit: number) {
    return this.inOrder((m) => m.mode === mode && m.peerId === peerId).slice(-limit);
  }

  async listConversations(mode: ModeKey) {
    return structuredClone(summarize(this.inOrder((m) => m.mode === mode)));
  }

  async expiredMessages(now: string) {
    return structuredClone(this.inOrder((m) => !!m.expiresAt && m.expiresAt <= now));
  }

  async markRead(mode: ModeKey, peerId: string) {
    let read: StoredMessage[] = [];
    await this.change(() => {
      read = this.inOrder((m) => m.mode === mode && m.peerId === peerId && !m.read).map((m) => ({
        ...m,
        read: true,
      }));
      return read.map((value) => ({ table: 'messages', key: value.id, value }));
    });
    return structuredClone(read);
  }

  deleteMessages(ids: string[]) {
    return this.remove('messages', ids);
  }

  async usesAttachment(id: string) {
    return [...this.tables.messages.values()].some(
      ({ body }) => body.kind === 'attachment' && body.attachment.id === id,
    );
  }

  saveGroup(group: GroupRecord) {
    return this.put('groups', group.id, group);
  }

  async getGroup(id: string) {
    return this.get('groups', id);
  }

  async listGroups() {
    return this.all('groups');
  }

  async getChat(mode: ModeKey, peerId: string) {
    return this.get('chats', chatKey({ peerId, mode })) ?? this.get('chats', peerId);
  }

  saveChat(settings: ChatSettings) {
    return this.put('chats', chatKey(settings), settings);
  }

  async listChats() {
    return this.all('chats');
  }

  async listOutgoing() {
    return this.all('outgoing').sort((a, b) => a.seq - b.seq);
  }

  saveOutgoing(item: Outgoing) {
    return this.put('outgoing', item.id, item);
  }

  deleteOutgoing(id: string) {
    return this.remove('outgoing', [id]);
  }

  hold(item: Held) {
    const value = structuredClone(item);
    return this.change(() => {
      const { held } = this.tables;
      if (held.has(value.id)) return [];
      const waiting = [...held.values(), value];
      const own = waiting.filter((h) => h.senderId === value.senderId).slice(0, -HELD_PER_SENDER);
      const dropped = new Set(own);
      const extra = waiting.filter((h) => !dropped.has(h)).slice(0, -HELD_MAX);
      return [
        { table: 'held', key: value.id, value },
        ...[...own, ...extra].map((h): Change => ({ table: 'held', key: h.id, value: null })),
      ];
    });
  }

  async listHeld(targetId: string) {
    return this.all('held').filter((h) => h.targetId === targetId);
  }

  async allHeld() {
    return this.all('held');
  }

  dropHeld(id: string) {
    return this.remove('held', [id]);
  }

  async listPeople() {
    return this.all('people');
  }

  savePeople(people: Person[]) {
    const rows = structuredClone(people).map((value): Change => ({
      table: 'people',
      key: value.profile.accountId,
      value,
    }));
    return this.change(() => rows);
  }

  deletePerson(accountId: string) {
    return this.remove('people', [accountId]);
  }

  async loadPreferences() {
    return this.get('preferences', ONLY) ?? { ...DEFAULT_PREFERENCES };
  }

  savePreferences(preferences: Preferences) {
    return this.put('preferences', ONLY, preferences);
  }

  saveCall(call: CallRecord) {
    return this.put('calls', call.id, call);
  }

  async listCalls() {
    return this.all('calls').sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  deleteCalls(mode: ModeKey, peerId: string) {
    return this.change(() =>
      [...this.tables.calls.values()]
        .filter((c) => c.mode === mode && c.peerId === peerId)
        .map((c) => ({ table: 'calls', key: c.id, value: null })),
    );
  }
}

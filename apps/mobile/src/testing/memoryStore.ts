import type { ModeKey } from '@lumen/contracts';
import { MemoryDeviceStore } from '@lumen/messaging/client';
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
} from '@/messaging/store';

const bySentAt = (a: StoredMessage, b: StoredMessage) => a.sentAt.localeCompare(b.sentAt);

/** Una fila por conversación, la más reciente primero. */
function summarize(messages: StoredMessage[]): Conversation[] {
  const byPeer = new Map<string, Conversation>();
  for (const m of [...messages].sort(bySentAt)) {
    const current = byPeer.get(m.peerId);
    const unread = (current?.unread ?? 0) + (m.mine || m.read ? 0 : 1);
    byPeer.set(m.peerId, { peerId: m.peerId, mode: m.mode, last: m, unread });
  }
  return [...byPeer.values()].sort((a, b) => bySentAt(b.last, a.last));
}

/** La base local de las pruebas, en memoria: se comporta como la de SQLite. */
export class MemoryMessagingStore extends MemoryDeviceStore implements MessagingStore {
  private messages = new Map<string, StoredMessage>();
  private groups = new Map<string, GroupRecord>();
  private chats = new Map<string, ChatSettings>();
  private calls = new Map<string, CallRecord>();
  private outgoing = new Map<string, Outgoing>();
  private held: Held[] = [];
  private people = new Map<string, Person>();
  private preferences = DEFAULT_PREFERENCES;

  async listPeople() {
    return [...this.people.values()];
  }

  async savePeople(people: Person[]) {
    for (const person of people) this.people.set(person.profile.accountId, person);
  }

  async deletePerson(accountId: string) {
    this.people.delete(accountId);
  }

  async close() {}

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
    if (this.held.some((h) => h.id === item.id)) return;
    const mine = [...this.held.filter((h) => h.senderId === item.senderId), item];
    const kept = new Set(mine.slice(-HELD_PER_SENDER));
    this.held = [...this.held, item]
      .filter((h) => h.senderId !== item.senderId || kept.has(h))
      .slice(-HELD_MAX);
  }

  async listHeld(targetId: string) {
    return this.held.filter((h) => h.targetId === targetId);
  }

  async allHeld() {
    return this.held;
  }

  async dropHeld(id: string) {
    this.held = this.held.filter((h) => h.id !== id);
  }

  async usesAttachment(id: string) {
    return [...this.messages.values()].some(
      ({ body }) => body.kind === 'attachment' && body.attachment.id === id,
    );
  }

  async saveCall(call: CallRecord) {
    this.calls.set(call.id, { ...call });
  }

  async listCalls() {
    return [...this.calls.values()]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((c) => ({ ...c }));
  }

  async deleteCalls(mode: ModeKey, peerId: string) {
    for (const c of [...this.calls.values()])
      if (c.mode === mode && c.peerId === peerId) this.calls.delete(c.id);
  }

  async deleteMessages(ids: string[]) {
    ids.forEach((id) => this.messages.delete(id));
  }

  async getChat(mode: ModeKey, peerId: string) {
    const c = this.chats.get(chatKey({ peerId, mode })) ?? this.chats.get(peerId);
    return c ? { ...c } : null;
  }

  async saveChat(settings: ChatSettings) {
    this.chats.set(chatKey(settings), { ...settings });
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
    if (this.messages.has(message.id)) this.messages.set(message.id, structuredClone(message));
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

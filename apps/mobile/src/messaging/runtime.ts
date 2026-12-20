import {
  EDIT_WINDOW_MS,
  type AttachmentPointer,
  type ChatBody,
  type ChatContent,
  type GroupState,
  type ModeKey,
  type PublicProfile,
  type ReactionEmoji,
  type Rsvp,
} from '@lumen/contracts';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import type { SignalEngine } from '@lumen/crypto/engine';
import { MessagingClient, type MessagingApi } from '@lumen/messaging/client';
import type { AttachmentFiles } from './attachments';
import {
  allowedChange,
  allowedCreation,
  canSend,
  DEFAULT_GROUP_SETTINGS,
  isAdmin,
  isMember,
  memberIds,
  mergeLabels,
  systemEvents,
  withoutMember,
} from './groups';
import {
  summarize,
  type Conversation,
  type GroupRecord,
  type MessageBody,
  type MessagingStore,
  type StoredMessage,
} from './store';

type Content<K extends ChatContent['kind']> = Extract<ChatContent, { kind: K }>;
/** Lo que se ve en el chat; lo demás (reacciones, votos, cambios del grupo) modifica lo existente. */
const VISIBLE = new Set<ChatContent['kind']>(['text', 'attachment', 'contact', 'poll', 'event']);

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

  /**
   * Envía cualquier contenido a un contacto o a un grupo y lo aplica en local como si hubiera
   * llegado. En un grupo va cifrado a cada miembro por separado.
   */
  async send(peerId: string, mode: ModeKey, body: ChatBody): Promise<void> {
    const group = await this.deps.store.getGroup(peerId);
    if (group && !this.mayPost(group, this.accountId, body.kind)) {
      throw new Error('Sin permiso en el grupo');
    }
    const content = this.envelope(body, group?.mode ?? mode, group?.id);
    if (group) await this.client.sendToMany(memberIds(group), content);
    else await this.client.send(peerId, content);
    await this.apply(this.accountId, peerId, content);
  }

  /** Crea un grupo en el que somos administradores (MSG-02). Devuelve su id. */
  async createGroup(mode: ModeKey, name: string, members: string[]): Promise<string> {
    const id = uuidv7(this.now().getTime());
    const others = [...new Set(members)].filter((m) => m !== this.accountId);
    const group: GroupState = {
      id,
      name,
      revision: 0,
      members: [
        { accountId: this.accountId, role: 'admin' },
        ...others.map((accountId) => ({ accountId, role: 'member' as const })),
      ],
      settings: DEFAULT_GROUP_SETTINGS,
      labels: {},
    };
    await this.publishGroup(null, group, mode);
    return id;
  }

  /** Cambia el grupo (nombre, miembros, administradores, permisos) si los permisos lo dejan. */
  async updateGroup(groupId: string, change: (g: GroupState) => GroupState): Promise<void> {
    const current = await this.deps.store.getGroup(groupId);
    if (!current) throw new Error('Grupo desconocido');
    const { mode, left: _left, ...state } = current;
    const next = { ...change(state), revision: current.revision + 1 };
    if (!allowedChange(current, next, this.accountId)) throw new Error('Sin permiso en el grupo');
    await this.publishGroup(current, next, mode);
  }

  /** El modo lo pone el grupo: `send` usa siempre el suyo. */
  setGroupLabel = (groupId: string, label: string | null) =>
    this.send(groupId, 'social', { kind: 'groupLabel', label });

  leaveGroup = (groupId: string) => this.send(groupId, 'social', { kind: 'groupLeave' });

  group = (id: string): Promise<GroupRecord | null> => this.deps.store.getGroup(id);

  /** Nombre de una conversación: el del grupo o el del contacto. */
  async displayName(id: string): Promise<string> {
    const group = await this.group(id);
    if (group) return group.name;
    const p = await this.profile(id);
    return p.displayName ?? `@${p.username}`;
  }

  vote = (m: StoredMessage, choices: number[]) =>
    this.send(m.peerId, m.mode, { kind: 'vote', targetId: m.id, choices });

  rsvp = (m: StoredMessage, answer: Rsvp) =>
    this.send(m.peerId, m.mode, { kind: 'rsvp', targetId: m.id, answer });

  async sendText(peerId: string, mode: ModeKey, text: string, replyTo?: string): Promise<void> {
    const mentions = await this.mentionsIn(peerId, text);
    await this.send(peerId, mode, {
      kind: 'text',
      text,
      ...(replyTo ? { replyTo } : {}),
      ...(mentions.length ? { mentions } : {}),
    });
  }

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
    if (m.body.kind === 'deleted' || m.body.kind === 'system') return;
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

  private envelope(body: ChatBody, mode: ModeKey, groupId?: string): ChatContent {
    const now = this.now();
    const head = { v: 1, id: uuidv7(now.getTime()), sentAt: now.toISOString(), mode } as const;
    return { ...body, ...head, ...(groupId ? { groupId } : {}) } as ChatContent;
  }

  /** Miembros del grupo nombrados con @usuario en el texto (MSG-02). */
  private async mentionsIn(peerId: string, text: string): Promise<string[]> {
    const group = await this.group(peerId);
    const tokens = text.match(/@[\w.]+/g) ?? [];
    const named = new Set(tokens.map((t) => t.slice(1).replace(/\.+$/, '').toLowerCase()));
    if (!group || !named.size) return [];
    const profiles = await Promise.all(
      memberIds(group).map((id) => this.profile(id).catch(() => null)),
    );
    return profiles
      .filter((p): p is PublicProfile => !!p && named.has(p.username.toLowerCase()))
      .map((p) => p.accountId);
  }

  /** Manda el estado nuevo a los miembros de antes y de después: así los quitados se enteran. */
  private async publishGroup(current: GroupState | null, next: GroupState, mode: ModeKey) {
    const content = this.envelope({ kind: 'group', group: next }, mode, next.id);
    const recipients = [...(current ? memberIds(current) : []), ...memberIds(next)];
    await this.client.sendToMany(recipients, content);
    await this.apply(this.accountId, next.id, content);
  }

  /** En un grupo escribe quien es miembro y, si solo escriben los administradores, quien lo es. */
  private mayPost(group: GroupRecord, senderId: string, kind: ChatContent['kind']) {
    if (VISIBLE.has(kind)) return canSend(group, senderId);
    return !group.left && isMember(group, senderId);
  }

  private async fetchAll() {
    const { messages, identityChanges } = await this.client.fetch();
    identityChanges.forEach((id) => this.identityChanges.add(id));
    for (const { senderId, content } of messages) {
      const peerId =
        content.groupId ??
        (senderId === this.accountId ? (content.conversationWith ?? senderId) : senderId);
      await this.apply(senderId, peerId, content);
    }
    if (identityChanges.length) this.notify();
  }

  /** Aplica un contenido, propio o ajeno, al historial local. */
  private async apply(senderId: string, peerId: string, content: ChatContent) {
    if (content.kind === 'group') return this.applyGroup(senderId, content);
    const group = content.groupId ? await this.deps.store.getGroup(content.groupId) : null;
    if (content.groupId && (!group || !this.mayPost(group, senderId, content.kind))) return;
    switch (content.kind) {
      case 'reaction':
        return this.updateTarget(content.targetId, peerId, (m) => ({
          ...m,
          reactions: setOrDelete(m.reactions, senderId, content.emoji),
        }));
      case 'edit':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.senderId === senderId &&
          m.body.kind === 'text' &&
          Date.parse(content.sentAt) - Date.parse(m.sentAt) <= EDIT_WINDOW_MS
            ? { ...m, body: { kind: 'text', text: content.text }, editedAt: content.sentAt }
            : null,
        );
      case 'delete':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.senderId === senderId
            ? { ...m, body: { kind: 'deleted' }, reactions: {}, transcript: undefined }
            : null,
        );
      case 'vote':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.body.kind === 'poll' &&
          validChoices(content.choices, m.body.poll.options.length, m.body.poll.multiple)
            ? {
                ...m,
                votes: setOrDelete(
                  m.votes ?? {},
                  senderId,
                  content.choices.length ? content.choices : null,
                ),
              }
            : null,
        );
      case 'rsvp':
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.body.kind === 'event'
            ? { ...m, rsvps: { ...m.rsvps, [senderId]: content.answer } }
            : null,
        );
      case 'groupLabel':
        return this.saveGroup({
          ...group!,
          labels: setOrDelete(group!.labels, senderId, content.label),
        });
      case 'groupLeave':
        await this.saveGroup({
          ...withoutMember(group!, senderId),
          left: group!.left || senderId === this.accountId,
        });
        return this.saveVisible(senderId, peerId, content, {
          kind: 'system',
          event: 'left',
          actorId: senderId,
          targetIds: [],
        });
      default: {
        const {
          v: _v,
          id: _id,
          sentAt: _s,
          mode: _m,
          conversationWith: _c,
          groupId: _g,
          replyTo,
          forwarded,
          ...body
        } = content;
        return this.saveVisible(senderId, peerId, content, body, { replyTo, forwarded });
      }
    }
  }

  private async saveVisible(
    senderId: string,
    peerId: string,
    content: ChatContent,
    body: MessageBody,
    extra: { replyTo?: string; forwarded?: boolean } = {},
  ) {
    const mine = senderId === this.accountId;
    await this.deps.store.saveMessages([
      {
        id: content.id,
        peerId,
        senderId,
        mode: content.mode,
        mine,
        sentAt: content.sentAt,
        read: mine,
        body,
        reactions: {},
        ...(extra.replyTo ? { replyTo: extra.replyTo } : {}),
        ...(extra.forwarded ? { forwarded: true } : {}),
      },
    ]);
    this.notify();
  }

  /** Crear o cambiar un grupo: cada miembro comprueba que quien lo cambia tiene permiso. */
  private async applyGroup(senderId: string, content: Content<'group'>) {
    const next = content.group;
    const current = await this.deps.store.getGroup(next.id);
    if (content.groupId !== next.id) return;
    const accepted = current
      ? allowedChange(current, next, senderId)
      : allowedCreation(next, senderId, this.accountId);
    if (!accepted) return;
    await this.deps.store.saveGroup({
      ...next,
      labels: mergeLabels(current, next),
      mode: current?.mode ?? content.mode,
      left: !isMember(next, this.accountId),
    });
    for (const body of systemEvents(current, next, senderId)) {
      await this.saveVisible(senderId, next.id, { ...content, id: uuidv7() }, body);
    }
    this.notify();
  }

  private async saveGroup(group: GroupRecord) {
    await this.deps.store.saveGroup(group);
    this.notify();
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

  isAdminOf = (group: GroupRecord) => isAdmin(group, this.accountId);

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  private notify() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}

/** Pone o quita la entrada de una cuenta (reacciones, votos, etiquetas). */
function setOrDelete<V>(
  record: Record<string, V>,
  key: string,
  value: V | null,
): Record<string, V> {
  const { [key]: _old, ...rest } = record;
  return value === null ? rest : { ...rest, [key]: value };
}

const validChoices = (choices: number[], options: number, multiple: boolean) =>
  new Set(choices).size === choices.length &&
  choices.every((c) => c < options) &&
  (multiple || choices.length <= 1);

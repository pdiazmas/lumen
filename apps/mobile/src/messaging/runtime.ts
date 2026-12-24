import { E2eError } from '@lumen/crypto/engine';
import {
  EDIT_WINDOW_MS,
  MAX_FORWARD_SCORE,
  type DisappearingTimer,
  type AttachmentPointer,
  type ChatBody,
  type ChatContent,
  type GroupState,
  type ModeKey,
  type PublicProfile,
  type ReactionEmoji,
  type Rsvp,
} from '@lumen/contracts';
import { hashPassword, initCrypto, uuidv7, verifyPassword } from '@lumen/crypto';
import type { OlmEngine } from '@lumen/crypto/engine';
import { MessagingClient, type MessagingApi } from '@lumen/messaging/client';
import type { AttachmentFiles } from './attachments';
import {
  allowedChange,
  allowedCreation,
  canRename,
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
  defaultChatSettings,
  isViewOnce,
  summarize,
  type CallRecord,
  type ChatSettings,
  type Conversation,
  type GroupRecord,
  type MessageBody,
  type MessagingStore,
  type Preferences,
  type StoredMessage,
  UNSENT_MAX,
  type PendingMessage,
} from './store';

/** El envío no ha llegado al servidor porque no hay conexión (lo dice la capa de red). */
const isOffline = (error: unknown) => (error as { code?: unknown } | null)?.code === 'NETWORK';

type Content<K extends ChatContent['kind']> = Extract<ChatContent, { kind: K }>;
/** Lo que se ve en el chat; lo demás (reacciones, votos, cambios del grupo) modifica lo existente. */
/** Avisos por contacto que se guardan en el móvil hasta que se leen. */
export const PEER_NOTICES = ['unreadableFrom', 'newDeviceOf'] as const;
export type PeerNotice = (typeof PEER_NOTICES)[number];

const VISIBLE = new Set<ChatContent['kind']>(['text', 'attachment', 'contact', 'poll', 'event']);

/** Un aviso de llamada que no es una invitación (la clave de un enlace, colgar) no abre chat. */
const opensChat = (content: ChatContent) => content.kind !== 'call' || content.action === 'invite';
type VisibleExtra = Pick<StoredMessage, 'replyTo' | 'forwarded' | 'expiresAt'>;

/** Aviso de llamada recibido por el chat cifrado: invitación, clave, rechazo o fin (MSG-17). */
export interface CallSignal {
  senderId: string;
  /** La conversación: el contacto o el grupo. */
  peerId: string;
  content: Content<'call'>;
}

/**
 * Reglas de chat de un modo, que aporta el pilar dueño del modo (Citas). El Núcleo las aplica sin
 * conocer la lógica del pilar.
 */
export interface ModeRules {
  /**
   * Quién puede tener un chat 1:1 contigo (Citas: solo sus matches). Si no puede comprobarlo (sin
   * conexión), lanza y el chat llega como solicitud.
   */
  allows?: (peerId: string) => Promise<boolean>;
  /**
   * false si has elegido que nadie te escriba en este modo (NUC-10): quien no tiene ya un chat
   * contigo no puede abrir uno ni meterte en un grupo.
   */
  open?: () => Promise<boolean>;
  /** Avisa antes de enviar lenguaje ofensivo y lo oculta al recibirlo. */
  screenOffensive?: boolean;
  /** Las fotos y los vídeos recibidos llegan ocultos hasta tocarlos. */
  hideMedia?: boolean;
}
export type ModeRulesByMode = Partial<Record<ModeKey, ModeRules>>;

export interface RuntimeDeps {
  accountId: string;
  engine: OlmEngine;
  api: MessagingApi;
  store: MessagingStore;
  files: AttachmentFiles;
  profiles: (accountId: string) => Promise<PublicProfile>;
  rules?: ModeRulesByMode;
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
  private readonly callListeners = new Set<(signal: CallSignal) => void>();
  private readonly profileCache = new Map<string, Promise<PublicProfile>>();
  private syncing: Promise<void> | null = null;
  /** Han pedido otra descarga con una en marcha: se repite al terminar. */
  private syncAgain = false;
  /** El último envío fallido de cada chat, para repetirlo con el mismo id. */
  private readonly unsent = new Map<string, { what: string; content: ChatContent }>();
  /** Textos que no han salido por falta de conexión, en el orden en que se escribieron. */
  private pending: PendingMessage[] = [];
  private flushing: Promise<void> | null = null;
  /** Sube con cada cambio: las pantallas lo usan para saber cuándo releer. */
  version = 0;
  /** Contactos con identidad nueva: no se les escribe hasta que el usuario lo acepte (SEC-17). */
  readonly identityChanges = new Set<string>();
  /** Contactos de quienes ha llegado un mensaje que no se ha podido descifrar, hasta que se lee el aviso. */
  readonly unreadableFrom = new Set<string>();
  /** Contactos que han añadido un dispositivo y aún no se ha dicho (SEG-44). */
  readonly newDeviceOf = new Set<string>();
  /** Los chats ocultos se ven tras escribir el código, hasta que se vuelven a ocultar (MSG-07). */
  private revealed = false;

  constructor(private readonly deps: RuntimeDeps) {
    this.accountId = deps.accountId;
    this.client = new MessagingClient(deps.accountId, deps.engine, deps.api, deps.store);
  }

  /** `sync: false` si quien arranca va a pedir la primera descarga por su cuenta. */
  async start({ sync = true }: { sync?: boolean } = {}): Promise<void> {
    await initCrypto();
    await this.client.start();
    const saved = await this.preferences();
    for (const kind of PEER_NOTICES) for (const id of saved[kind] ?? []) this[kind].add(id);
    for (const { peerId, ...failed } of saved.unsent ?? []) this.unsent.set(peerId, failed);
    this.pending = saved.pending ?? [];
    if (sync) await this.sync();
  }

  /** Borra del móvil los mensajes temporales caducados y sus archivos (MSG-06). */
  async purgeExpired(): Promise<void> {
    const now = this.now().toISOString();
    const expired = (await this.deps.store.allMessages()).filter(
      (m) => m.expiresAt && m.expiresAt <= now,
    );
    if (!expired.length) return;
    await Promise.all(expired.map((m) => this.removeFile(m)));
    await this.deps.store.deleteMessages(expired.map((m) => m.id));
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Las llamadas se enteran aquí de los avisos que llegan de otras cuentas. */
  onCallSignal(listener: (signal: CallSignal) => void): () => void {
    this.callListeners.add(listener);
    return () => this.callListeners.delete(listener);
  }

  saveCall = async (call: CallRecord): Promise<void> => {
    await this.deps.store.saveCall(call);
    this.notify();
  };

  calls = (): Promise<CallRecord[]> => this.deps.store.listCalls();

  /**
   * Descarga lo pendiente. Si ya hay una descarga en marcha se espera a esa, y al acabar se hace
   * otra: lo que llegó al servidor mientras tanto no se queda hasta el siguiente aviso (SYNC-01).
   */
  sync(): Promise<void> {
    if (this.syncing) {
      this.syncAgain = true;
      return this.syncing;
    }
    this.syncing = this.fetchUntilQuiet().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async fetchUntilQuiet(): Promise<void> {
    do {
      this.syncAgain = false;
      await this.fetchAll();
    } while (this.syncAgain);
    // Si se ha podido descargar hay conexión: sale lo que se escribió sin ella.
    void this.flushPending();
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
    if (!group && (await this.allowedIn(mode, peerId)) === false) {
      throw new Error('El modo no permite este chat');
    }
    const { timer } = await this.chat(peerId);
    const timed = timer && VISIBLE.has(body.kind) ? { ...body, expiresIn: timer } : body;
    // Un envío que falla se repite con el mismo id: si la primera vez sí llegó (se perdió solo la
    // respuesta) o llegó a parte del grupo, quien ya lo tiene no lo ve dos veces (EST-80).
    const what = JSON.stringify(timed);
    const failed = this.unsent.get(peerId);
    const content =
      failed?.what === what
        ? failed.content
        : this.envelope(timed as ChatBody, group?.mode ?? mode, group?.id);
    // Detrás de un texto pendiente del mismo chat va el siguiente, para que lleguen en orden.
    if (body.kind === 'text' && this.pending.some((p) => p.peerId === peerId)) {
      await this.setAside(peerId, content);
      return this.flushPending();
    }
    this.unsent.set(peerId, { what, content });
    if (failed?.what !== what) await this.saveUnsent();
    try {
      await this.deliver(peerId, content);
    } catch (error) {
      // Un texto escrito sin conexión no se pierde ni hay que repetirlo: queda pendiente.
      if (body.kind !== 'text' || !isOffline(error)) throw error;
      return this.setAside(peerId, content);
    }
    this.unsent.delete(peerId);
    await this.saveUnsent();
  }

  /** Cifra y manda un contenido ya montado, y lo aplica en local como si hubiera llegado. */
  private async deliver(peerId: string, content: ChatContent): Promise<void> {
    const group = await this.deps.store.getGroup(peerId);
    if (group) await this.client.sendToMany(memberIds(group), content);
    else {
      await this.client.send(peerId, content).catch((error: unknown) => {
        // La identidad del contacto ha cambiado: sale el aviso para aceptarla antes de escribirle.
        if (error instanceof E2eError && error.code === 'UNTRUSTED_IDENTITY') {
          this.identityChanges.add(peerId);
          this.notify();
        }
        throw error;
      });
      if (await this.noteNewDevices()) this.notify();
      if (VISIBLE.has(content.kind)) await this.updateChat(peerId, { accepted: true });
    }
    await this.apply(this.accountId, peerId, content);
  }

  private async setAside(peerId: string, content: ChatContent): Promise<void> {
    this.unsent.delete(peerId);
    this.pending = [...this.pending, { peerId, content }].slice(-UNSENT_MAX);
    await this.saveUnsent();
    this.notify();
  }

  /** Los textos de un chat que esperan a salir, para pintarlos como pendientes. */
  pendingIn = async (peerId: string): Promise<PendingMessage[]> =>
    this.pending.filter((p) => p.peerId === peerId);

  /** Manda lo pendiente, en orden. Se llama sola al volver la conexión; una sola a la vez. */
  flushPending(): Promise<void> {
    this.flushing ??= this.drainPending()
      .catch(() => undefined)
      .finally(() => {
        this.flushing = null;
      });
    return this.flushing;
  }

  private async drainPending(): Promise<void> {
    for (const next of this.pending.filter((p) => !p.failed)) {
      try {
        await this.deliver(next.peerId, next.content);
        this.pending = this.pending.filter((p) => p !== next);
      } catch (error) {
        // Sigue sin conexión: se queda todo como está hasta la próxima vez.
        if (isOffline(error)) return;
        // Otro fallo (identidad nueva, bloqueo): no se insiste solo; la persona decide.
        this.pending = this.pending.map((p) => (p === next ? { ...p, failed: true as const } : p));
      }
      await this.saveUnsent();
      this.notify();
    }
  }

  /** Reintenta un pendiente que falló, o lo descarta. */
  async retryPending(id: string): Promise<void> {
    this.pending = this.pending.map((p) =>
      p.content.id === id ? { peerId: p.peerId, content: p.content } : p,
    );
    this.notify();
    await this.flushPending();
  }

  async discardPending(id: string): Promise<void> {
    this.pending = this.pending.filter((p) => p.content.id !== id);
    await this.saveUnsent();
    this.notify();
  }

  chat = async (peerId: string): Promise<ChatSettings> =>
    (await this.deps.store.getChat(peerId)) ?? defaultChatSettings(peerId);

  /** Activa o quita los mensajes temporales para los dos o para todo el grupo (MSG-06). */
  setTimer = (peerId: string, mode: ModeKey, seconds: DisappearingTimer | null) =>
    this.send(peerId, mode, { kind: 'timer', seconds });

  preferences = (): Promise<Preferences> => this.deps.store.loadPreferences();

  async setReadReceipts(readReceipts: boolean): Promise<void> {
    await this.deps.store.savePreferences({ ...(await this.preferences()), readReceipts });
    this.notify();
  }

  /** Guarda el código secreto como hash Argon2id: el código no se guarda nunca (MSG-07). */
  async setSecretCode(code: string): Promise<void> {
    await initCrypto();
    const secretCode = hashPassword(code.normalize('NFKC'));
    await this.deps.store.savePreferences({ ...(await this.preferences()), secretCode });
    this.notify();
  }

  async setHidden(peerId: string, hidden: boolean): Promise<void> {
    if (hidden && !(await this.preferences()).secretCode) throw new Error('Falta el código');
    await this.updateChat(peerId, { hidden });
  }

  /** Muestra los chats ocultos si el código es el correcto. */
  async reveal(code: string): Promise<boolean> {
    const { secretCode } = await this.preferences();
    if (!secretCode) return false;
    await initCrypto();
    if (!verifyPassword(secretCode, code.normalize('NFKC'))) return false;
    this.revealed = true;
    this.notify();
    return true;
  }

  hideAgain(): void {
    this.revealed = false;
    this.notify();
  }

  get showingHidden(): boolean {
    return this.revealed;
  }

  /** Solicitudes de desconocidos: no saben si las has leído hasta que las aceptas (MSG-33). */
  async requests(mode: ModeKey): Promise<Conversation[]> {
    if (this.rules(mode).allows) return [];
    const pending = new Set(
      (await this.deps.store.listChats()).filter((c) => !c.accepted).map((c) => c.peerId),
    );
    return summarize(await this.deps.store.listMessages(mode)).filter((c) => pending.has(c.peerId));
  }

  accept = (peerId: string) => this.updateChat(peerId, { accepted: true });

  /** ¿Es alguien con quien ya se habla? En los modos con regla propia (un match) siempre lo es. */
  knows = async (peerId: string, mode: ModeKey): Promise<boolean> =>
    !!this.rules(mode).allows || (await this.chat(peerId)).accepted;

  /** Borra la solicitud y sus mensajes; si vuelve a escribir, llega otra solicitud. */
  async decline(peerId: string, mode: ModeKey): Promise<void> {
    await this.forget(mode, peerId);
    await this.updateChat(peerId, { accepted: true });
  }

  /** Borra de este móvil una conversación de un modo con sus archivos (deshacer un match). */
  async forget(mode: ModeKey, peerId: string): Promise<void> {
    const messages = await this.deps.store.listMessages(mode, peerId);
    if (!messages.length) return;
    await Promise.all(messages.map((m) => this.removeFile(m)));
    await this.deps.store.deleteMessages(messages.map((m) => m.id));
    this.notify();
  }

  /** Reglas de chat del modo (las aporta su pilar); sin pilar, ninguna. */
  rules(mode: ModeKey): ModeRules {
    return this.deps.rules?.[mode] ?? {};
  }

  /** Borra los chats 1:1 que la política de su modo ya no permite (un match deshecho por la otra persona). */
  async enforcePolicies(): Promise<void> {
    for (const [mode, { allows }] of Object.entries(this.deps.rules ?? {}) as [
      ModeKey,
      ModeRules,
    ][]) {
      if (!allows) continue;
      for (const { peerId } of summarize(await this.deps.store.listMessages(mode))) {
        if (await this.deps.store.getGroup(peerId)) continue;
        if ((await allows(peerId).catch(() => true)) === false) await this.forget(mode, peerId);
      }
    }
  }

  /** Últimos mensajes de texto de alguien en un chat: lo que se adjunta a una denuncia (MSG-40). */
  async reportEvidence(peerId: string, mode: ModeKey, senderId: string, limit: number) {
    const texts = (await this.deps.store.listMessages(mode, peerId)).filter(
      (m) => m.senderId === senderId && m.body.kind === 'text',
    );
    return texts.slice(-limit).map((m) => ({
      sentAt: m.sentAt,
      text: m.body.kind === 'text' ? m.body.text : '',
    }));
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
    options: { caption?: string; viewOnce?: boolean } = {},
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
      ...(options.caption ? { caption: options.caption } : {}),
      ...(options.viewOnce ? { viewOnce: true } : {}),
    });
  }

  react = (m: StoredMessage, emoji: ReactionEmoji | null) =>
    this.send(m.peerId, m.mode, { kind: 'reaction', targetId: m.id, emoji });

  edit = (m: StoredMessage, text: string) =>
    this.send(m.peerId, m.mode, { kind: 'edit', targetId: m.id, text });

  remove = (m: StoredMessage) => this.send(m.peerId, m.mode, { kind: 'delete', targetId: m.id });

  /**
   * Reenvía el contenido con la cuenta de reenvíos (MSG-10, MSG-41). Los adjuntos no se vuelven a
   * subir; las menciones solo valen en su grupo.
   */
  async forward(m: StoredMessage, toPeerId: string): Promise<void> {
    const { body } = m;
    if (body.kind === 'deleted' || body.kind === 'system' || isViewOnce(m)) return;
    const forwarded = Math.min((m.forwarded ?? 0) + 1, MAX_FORWARD_SCORE);
    const content = body.kind === 'text' ? { kind: 'text' as const, text: body.text } : body;
    await this.send(toPeerId, m.mode, { ...content, forwarded } as ChatBody);
  }

  /** Abre una foto o vídeo de una sola vez: se baja y se descifra (MSG-05). */
  async openViewOnce(m: StoredMessage): Promise<string> {
    if (m.mine || m.body.kind !== 'attachment' || !m.body.viewOnce)
      throw new Error('No disponible');
    return this.deps.files.download(m.body.attachment);
  }

  /** Al cerrarla se borra el archivo y queda solo «Abierta». */
  async closeViewOnce(m: StoredMessage): Promise<void> {
    if (m.body.kind !== 'attachment' || !m.body.viewOnce) return;
    await this.removeFile(m);
    await this.deps.store.updateMessage({
      ...m,
      body: { kind: 'opened', type: m.body.attachment.type },
    });
    this.notify();
  }

  canEdit = (m: StoredMessage) =>
    m.mine &&
    m.body.kind === 'text' &&
    this.now().getTime() - Date.parse(m.sentAt) <= EDIT_WINDOW_MS;

  /**
   * Bandeja: sin solicitudes y sin los chats ocultos, salvo tras escribir el código. En un modo con
   * política, todo lo que queda ya está permitido.
   */
  async conversations(mode: ModeKey): Promise<Conversation[]> {
    const chats = new Map((await this.deps.store.listChats()).map((c) => [c.peerId, c]));
    return summarize(await this.deps.store.listMessages(mode)).filter((c) => {
      const chat = chats.get(c.peerId);
      const accepted = !!this.rules(mode).allows || !!chat?.accepted;
      return !chat || (accepted && (!chat.hidden || this.revealed));
    });
  }

  thread = (mode: ModeKey, peerId: string): Promise<StoredMessage[]> =>
    this.deps.store.listMessages(mode, peerId);

  message = (id: string) => this.deps.store.getMessage(id);

  /**
   * Marca el chat como leído. Si los dos tienen activadas las confirmaciones y el chat no es una
   * solicitud, se lo dice al contacto (MSG-34). En los grupos no se confirma la lectura.
   */
  async markRead(mode: ModeKey, peerId: string): Promise<void> {
    const unread = (await this.deps.store.listMessages(mode, peerId)).filter(
      (m) => !m.read && !m.mine && m.body.kind !== 'system',
    );
    await this.deps.store.markRead(mode, peerId);
    this.notify();
    const [chat, prefs, group] = await Promise.all([
      this.chat(peerId),
      this.preferences(),
      this.group(peerId),
    ]);
    if (!unread.length || group || !chat.accepted || !prefs.readReceipts) return;
    const targetIds = unread.map((m) => m.id).slice(-500);
    await this.send(peerId, mode, { kind: 'read', targetIds });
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

  /** El aviso de «mensaje sin descifrar» de un contacto ya se ha leído. */
  async dismissNotice(kind: PeerNotice, peerId: string): Promise<void> {
    this[kind].delete(peerId);
    this.notify();
    await this.saveNotices();
  }

  /** Los avisos se guardan en el móvil: cerrar la app antes de verlos no los pierde (ROB-65). */
  private async saveNotices(): Promise<void> {
    await this.deps.store.savePreferences({
      ...(await this.preferences()),
      unreadableFrom: [...this.unreadableFrom],
      newDeviceOf: [...this.newDeviceOf],
    });
  }

  /**
   * El envío en curso de cada chat se apunta antes de salir: si la app se cierra a medias o falla,
   * repetirlo después usa el mismo id y quien ya lo recibió no lo ve dos veces (EST-80).
   */
  private async saveUnsent(): Promise<void> {
    const unsent = [...this.unsent]
      .slice(-UNSENT_MAX)
      .map(([peerId, failed]) => ({ peerId, ...failed }));
    const { pending: _old, ...saved } = await this.preferences();
    await this.deps.store.savePreferences({
      ...saved,
      unsent,
      ...(this.pending.length ? { pending: this.pending } : {}),
    });
  }

  /** Recoge del cliente los contactos con dispositivo nuevo; true si hay alguno. */
  private async noteNewDevices(): Promise<boolean> {
    const peers = this.client.drainNewDevices();
    peers.forEach((id) => this.newDeviceOf.add(id));
    if (peers.length) await this.saveNotices();
    return peers.length > 0;
  }

  async acceptIdentity(peerId: string): Promise<void> {
    await this.client.acceptIdentity(peerId);
    this.identityChanges.delete(peerId);
    this.notify();
    // Lo que esa persona envió con su identidad nueva estaba retenido: ahora sí se puede abrir.
    await this.sync();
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
    const { messages, identityChanges, unreadableFrom } = await this.client.fetch();
    identityChanges.forEach((id) => this.identityChanges.add(id));
    unreadableFrom.forEach((id) => this.unreadableFrom.add(id));
    if (unreadableFrom.length) await this.saveNotices();
    const added = await this.noteNewDevices();
    for (const { senderId, content } of messages) {
      const peerId =
        content.groupId ??
        (senderId === this.accountId ? (content.conversationWith ?? senderId) : senderId);
      await this.apply(senderId, peerId, content);
    }
    // Ya están guardados en el móvil: dejan de estar pendientes en el cliente.
    await this.client.settle(messages.map((message) => message.id));
    if (identityChanges.length || unreadableFrom.length || added) this.notify();
    await this.purgeExpired();
    await this.enforcePolicies();
  }

  /** true o false según la política del modo; null si el modo no tiene o no se puede comprobar. */
  private async allowedIn(mode: ModeKey, peerId: string): Promise<boolean | null> {
    const { allows } = this.rules(mode);
    return allows ? allows(peerId).catch(() => null) : null;
  }

  /** true si en este modo has elegido que nadie nuevo te escriba. Si no se sabe, no se cierra. */
  private async closedTo(mode: ModeKey): Promise<boolean> {
    const { open } = this.rules(mode);
    return open ? !(await open().catch(() => true)) : false;
  }

  /**
   * Un grupo nuevo creado por otra persona sigue las reglas del modo que dice traer: en un modo
   * con política solo vale de quien podría escribirte, y en uno cerrado solo de quien ya tiene
   * chat contigo.
   */
  private async mayInvite(senderId: string, mode: ModeKey): Promise<boolean> {
    if (senderId === this.accountId) return true;
    if ((await this.allowedIn(mode, senderId)) === false) return false;
    if (await this.deps.store.getChat(senderId)) return true;
    return !(await this.closedTo(mode));
  }

  /** Aplica un contenido, propio o ajeno, al historial local. */
  private async apply(senderId: string, peerId: string, content: ChatContent) {
    if (content.kind === 'group') return this.applyGroup(senderId, content);
    const group = content.groupId ? await this.deps.store.getGroup(content.groupId) : null;
    if (content.groupId && (!group || !this.mayPost(group, senderId, content.kind))) return;
    const direct = !group && senderId !== this.accountId;
    const allowed = direct ? await this.allowedIn(content.mode, peerId) : null;
    if (allowed === false) return;
    const first = direct && !(await this.deps.store.getChat(peerId));
    if (first && (await this.closedTo(content.mode))) return;
    if (allowed === null && first && opensChat(content)) {
      await this.updateChat(peerId, { accepted: false });
    }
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
      case 'call':
        if (senderId !== this.accountId)
          this.callListeners.forEach((l) => l({ senderId, peerId, content }));
        return;
      case 'timer':
        if (group && !canRename(group, senderId)) return;
        await this.updateChat(peerId, { timer: content.seconds });
        return this.saveVisible(senderId, peerId, content, {
          kind: 'system',
          event: 'timer',
          actorId: senderId,
          targetIds: [],
          timer: content.seconds,
        });
      case 'read':
        if (group || !(await this.preferences()).readReceipts) return;
        for (const targetId of content.targetIds) {
          await this.updateTarget(targetId, peerId, (m) =>
            m.mine && m.senderId !== senderId && !m.readAt
              ? { ...m, readAt: content.sentAt }
              : null,
          );
        }
        return;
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
          expiresIn,
          ...body
        } = content;
        const expiresAt = expiresIn
          ? new Date(Date.parse(content.sentAt) + expiresIn * 1000).toISOString()
          : undefined;
        return this.saveVisible(senderId, peerId, content, body, { replyTo, forwarded, expiresAt });
      }
    }
  }

  private async saveVisible(
    senderId: string,
    peerId: string,
    content: ChatContent,
    body: MessageBody,
    extra: VisibleExtra = {},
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
        ...(extra.forwarded ? { forwarded: extra.forwarded } : {}),
        ...(extra.expiresAt ? { expiresAt: extra.expiresAt } : {}),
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
    if (!current && !(await this.mayInvite(senderId, content.mode))) return;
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

  private async updateChat(peerId: string, change: Partial<Omit<ChatSettings, 'peerId'>>) {
    await this.deps.store.saveChat({ ...(await this.chat(peerId)), ...change });
    this.notify();
  }

  /** Borra la copia local descifrada de un adjunto, si la hay. */
  private async removeFile(m: StoredMessage) {
    if (m.body.kind === 'attachment') await this.deps.files.remove(m.body.attachment);
  }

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

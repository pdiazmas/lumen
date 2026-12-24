import {
  ChatContentSchema,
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
  newGroupId,
  systemEvents,
  withoutMember,
} from './groups';
import {
  defaultChatSettings,
  isViewOnce,
  type CallRecord,
  type ChatSettings,
  type Conversation,
  type GroupRecord,
  type History,
  type MessageBody,
  type MessagingStore,
  OUTBOX_MAX,
  type Outgoing,
  type OutgoingFile,
  type PendingMessage,
  type Preferences,
  type StoredMessage,
} from './store';

export type { OutgoingFile };

/** Mandarlo más tarde puede salir bien: no hay red, el servidor está caído o pide esperar. */
function isTransient(error: unknown): boolean {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  return (
    code === 'NETWORK' ||
    code === 'RATE_LIMITED' ||
    code === 'UNAUTHENTICATED' ||
    (typeof status === 'number' && status >= 500)
  );
}

/**
 * La identidad del contacto ha cambiado y falta aceptarla. Se mira el código y no la clase: el error
 * puede venir de otra copia del módulo.
 */
const isUntrusted = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 'UNTRUSTED_IDENTITY';
/** En un grupo, falta aceptar la identidad de algún miembro. */
const UNTRUSTED = { code: 'UNTRUSTED_IDENTITY' } as const;

/** Ya salió para los demás del grupo; falta alguien cuya identidad hay que aceptar. */
const isHeldForUntrusted = (item: Outgoing) => !!item.failed && !!item.applied;

/** Los mensajes que se leen de una vez al abrir un chat o al pedir los anteriores. */
export const THREAD_PAGE = 60;
/** Mensajes por confirmación de lectura, como en el contrato. */
const READ_BATCH = 500;
/** Como mucho, diez avisos por segundo mientras se descarga. */
const NOTIFY_MS = 100;

/** La edición ha llegado tarde: el mensaje ya no se puede cambiar para nadie (MSG-10). */
export class EditExpiredError extends Error {
  constructor() {
    super('Fuera del plazo de edición');
  }
}

/** Un reloj mal puesto no ordena los mensajes ni alarga el plazo de edición: manda el del servidor. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;
const trustedTime = (sentAt: string, serverTimestamp: string) =>
  Math.abs(Date.parse(sentAt) - Date.parse(serverTimestamp)) <= CLOCK_TOLERANCE_MS
    ? sentAt
    : serverTimestamp;

type Content<K extends ChatContent['kind']> = Extract<ChatContent, { kind: K }>;
/** Avisos por contacto que se guardan en el móvil hasta que se leen. */
export const PEER_NOTICES = ['unreadableFrom', 'newDeviceOf'] as const;
export type PeerNotice = (typeof PEER_NOTICES)[number];

/** Lo que se ve en el chat; lo demás (reacciones, votos, cambios del grupo) modifica lo existente. */
const VISIBLE = new Set<ChatContent['kind']>(['text', 'attachment', 'contact', 'poll', 'event']);

/** Escribir o llamar: lo que en un grupo puede estar reservado a los administradores. */
const speaks = (body: ChatBody | ChatContent) =>
  VISIBLE.has(body.kind) || (body.kind === 'call' && body.action === 'invite');

/** Un aviso de llamada que no es una invitación (la clave de un enlace, colgar) no abre chat. */
const opensChat = (content: ChatContent) => content.kind !== 'call' || content.action === 'invite';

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
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  /** Han pedido otra descarga con una en marcha: se repite al terminar. */
  private syncAgain = false;
  /** Lo que aún no ha salido, en el orden en que se escribió; la copia de `outbox` en memoria. */
  private outbox: Outgoing[] = [];
  /** Quien está esperando a que salga lo suyo: se entera si el servidor lo rechaza. */
  private readonly waiters = new Map<
    string,
    { resolve: () => void; reject: (error: unknown) => void }
  >();
  /** Grupos desconocidos cuyo estado ya se ha pedido. */
  private readonly requestedGroups = new Set<string>();
  private readonly answeredRequests = new Set<string>();
  /** Leer, cambiar y guardar va de uno en uno: dos cambios a la vez no se pisan (ROB-18). */
  private changes: Promise<unknown> = Promise.resolve();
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
    this.outbox = await this.loadOutbox();
    if (sync) await this.sync();
  }

  /** La bandeja de salida, con los textos que las versiones anteriores guardaban en preferencias. */
  private async loadOutbox(): Promise<Outgoing[]> {
    const { store } = this.deps;
    const {
      pending,
      unsent: _unsent,
      ...preferences
    } = (await store.loadPreferences()) as Preferences & {
      pending?: Pick<Outgoing, 'peerId' | 'content'>[];
      unsent?: unknown;
    };
    for (const [seq, { peerId, content }] of (pending ?? []).entries()) {
      await store.saveOutgoing({ id: content.id, seq, peerId, content });
    }
    if (pending) await store.savePreferences(preferences);
    return store.listOutgoing();
  }

  /** Borra del móvil los mensajes temporales caducados y sus archivos (MSG-06). */
  async purgeExpired(): Promise<void> {
    const expired = await this.deps.store.expiredMessages(this.now().toISOString());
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
      if (this.notifyTimer) this.tellListeners();
    });
    return this.syncing;
  }

  private async fetchUntilQuiet(): Promise<void> {
    do {
      this.syncAgain = false;
      await this.fetchAll();
    } while (this.syncAgain);
    // Si se ha podido descargar hay conexión: sale lo que se escribió sin ella.
    void this.flushPending().catch(() => undefined);
  }

  /**
   * Envía cualquier contenido a un contacto o a un grupo y lo aplica en local como si hubiera
   * llegado. En un grupo va cifrado a cada miembro por separado. Sin conexión no falla: queda en la
   * bandeja de salida y sale solo al volver. Solo lanza si no se puede enviar de ninguna manera.
   */
  async send(peerId: string, mode: ModeKey, body: ChatBody, file?: OutgoingFile): Promise<void> {
    const group = await this.deps.store.getGroup(peerId);
    if (group && !this.mayPost(group, this.accountId, body)) {
      throw new Error('Sin permiso en el grupo');
    }
    if (!group && (await this.allowedIn(mode, peerId)) === false) {
      throw new Error('El modo no permite este chat');
    }
    const { timer } = await this.chat(peerId);
    const timed = timer && VISIBLE.has(body.kind) ? { ...body, expiresIn: timer } : body;
    const content = this.envelope(timed as ChatBody, group?.mode ?? mode, group?.id);
    const waiting = group ? memberIds(group) : undefined;
    // Un aviso de llamada solo vale ahora: si no sale, no se guarda para luego.
    if (content.kind === 'call') {
      const call: Outgoing = { id: content.id, seq: 0, peerId, content, waiting };
      return this.deliver(call).catch((error: unknown) => {
        // En un grupo basta con que le haya llegado a alguien.
        if (!call.applied) throw error;
      });
    }
    await this.enqueue({ peerId, content, waiting, file });
  }

  /** Guarda el contenido antes de enviarlo y espera a que salga o a que se quede pendiente. */
  private async enqueue(entry: Omit<Outgoing, 'id' | 'seq'>): Promise<void> {
    const queued = this.outbox.filter((item) => !isHeldForUntrusted(item));
    if (queued.length >= OUTBOX_MAX) throw new Error('Demasiados mensajes sin enviar');
    const item: Outgoing = {
      ...entry,
      id: entry.content.id,
      seq: (this.outbox.at(-1)?.seq ?? 0) + 1,
    };
    this.outbox.push(item);
    try {
      await this.deps.store.saveOutgoing(item);
    } catch (error) {
      this.outbox = this.outbox.filter((other) => other !== item);
      throw error;
    }
    const sent = new Promise<void>((resolve, reject) =>
      this.waiters.set(item.id, { resolve, reject }),
    );
    void this.flushPending();
    return sent;
  }

  /** Cifra y manda un contenido ya montado, y lo aplica en local como si hubiera llegado. */
  private async deliver(item: Outgoing): Promise<void> {
    if (item.file) await this.uploadFile(item);
    // Un temporal que ha esperado empieza a contar cuando sale: si no, llegaría ya caducado.
    if (VISIBLE.has(item.content.kind) && 'expiresIn' in item.content && !item.applied) {
      item.content = { ...item.content, sentAt: this.now().toISOString() };
    }
    const group = await this.deps.store.getGroup(item.peerId);
    if (group) item.waiting ??= memberIds(group);
    const serverTimestamp = item.waiting
      ? await this.deliverToGroup(item, item.waiting)
      : await this.deliverToPeer(item);
    await this.applyOutgoing(item, serverTimestamp);
  }

  private async deliverToPeer({ peerId, content }: Outgoing): Promise<string> {
    const serverTimestamp = await this.client.send(peerId, content).catch((error: unknown) => {
      // La identidad del contacto ha cambiado: sale el aviso para aceptarla antes de escribirle.
      if (isUntrusted(error)) {
        this.identityChanges.add(peerId);
        this.notify();
      }
      throw error;
    });
    if (await this.noteNewDevices()) this.notify();
    // A quien escribes o llamas ya le conoces: si te contesta o te devuelve la llamada, no es extraño.
    if (speaks(content)) await this.updateChat(peerId, { accepted: true });
    return serverTimestamp;
  }

  /**
   * A cada miembro que falta. Si alguno no se puede ahora, lo que falta queda apuntado y se repite
   * solo a ellos; los demás ya lo tienen y aquí ya se ve.
   */
  private async deliverToGroup(item: Outgoing, waiting: string[]): Promise<string> {
    const group = await this.deps.store.getGroup(item.peerId);
    if (group && !item.applied && !this.mayPost(group, this.accountId, item.content)) {
      throw new Error('Sin permiso en el grupo');
    }
    const report = await this.client.sendToMany(waiting, item.content);
    report.untrusted.forEach((id) => this.identityChanges.add(id));
    if ((await this.noteNewDevices()) || report.untrusted.length) this.notify();
    const { failed, untrusted, serverTimestamp } = report;
    if (failed.length || untrusted.length) {
      // Aquí ya se ve si le ha llegado a alguien o si solo falta aceptar la identidad de alguien.
      if (serverTimestamp || !failed.length) {
        await this.applyOutgoing(item, serverTimestamp ?? undefined);
      }
      item.waiting = [...untrusted, ...failed.map((f) => f.accountId)];
      // Manda lo que se arregla solo; después, lo que se arregla aceptando una identidad.
      const errors = failed.map((f) => f.error);
      throw errors.find(isTransient) ?? (untrusted.length ? UNTRUSTED : errors[0]);
    }
    return serverTimestamp ?? item.content.sentAt;
  }

  private async applyOutgoing(item: Outgoing, serverTimestamp?: string): Promise<void> {
    if (item.applied) return;
    const sentAt = serverTimestamp
      ? trustedTime(item.content.sentAt, serverTimestamp)
      : item.content.sentAt;
    await this.apply(this.accountId, item.peerId, { ...item.content, sentAt });
    item.applied = true;
  }

  /** Sube el adjunto y lo apunta antes de seguir: repetir el envío no lo sube otra vez. */
  private async uploadFile(item: Outgoing): Promise<void> {
    const { content, file } = item;
    if (!file || content.kind !== 'attachment') return;
    const { id, key, size } = await this.deps.files.upload(file.uri);
    item.content = { ...content, attachment: { ...content.attachment, id, key, size } };
    ChatContentSchema.parse(item.content);
    delete item.file;
    await this.deps.store.saveOutgoing(item);
    await this.deps.files.release(file.uri);
  }

  /**
   * Lo de un chat que espera a salir, para pintarlo como pendiente. Lo que se está enviando ahora
   * mismo no cuenta: aún lo tiene en la mano quien lo ha escrito.
   */
  pendingIn = async (peerId: string): Promise<PendingMessage[]> =>
    this.waitingToLeave()
      .filter((item) => item.peerId === peerId)
      .map((item) => ({
        message: this.toStored(this.accountId, peerId, item.content),
        ...(item.file ? { localUri: item.file.uri } : {}),
        failed: !!item.failed,
      }));

  private waitingToLeave = () =>
    this.outbox.filter(
      (item) => VISIBLE.has(item.content.kind) && !item.applied && !this.waiters.has(item.id),
    );

  /** Manda lo pendiente, en orden. Se llama sola al volver la conexión; una sola a la vez. */
  flushPending(): Promise<void> {
    if (!this.nextOutgoing()) return Promise.resolve();
    this.flushing ??= this.drainOutbox();
    return this.flushing;
  }

  private nextOutgoing = () => this.outbox.find((item) => !item.failed);

  private async drainOutbox(): Promise<void> {
    try {
      // Se mira la lista en cada vuelta: lo que se descarta o se escribe entretanto cuenta.
      for (let next = this.nextOutgoing(); next; next = this.nextOutgoing()) {
        const waiter = this.waiters.get(next.id);
        try {
          await this.deliver(next);
        } catch (error) {
          if (isTransient(error)) return await this.postpone();
          if (next.applied && isUntrusted(error)) {
            await this.keepForUntrusted(next);
            this.settleWaiter(next.id);
            continue;
          }
          // Otro fallo (identidad nueva, bloqueo) no se insiste solo. A quien lo acaba de escribir
          // se le dice y se queda con ello; lo que ya esperaba queda marcado para que decida.
          if (!waiter && VISIBLE.has(next.content.kind) && !next.applied) {
            next.failed = true;
            await this.deps.store.saveOutgoing(next);
            this.notify();
            continue;
          }
          await this.dropOutgoing(next);
          this.settleWaiter(next.id, error);
          continue;
        }
        await this.dropOutgoing(next);
        this.settleWaiter(next.id);
      }
    } catch (error) {
      // El almacén no ha podido guardar: nadie se queda esperando para siempre.
      [...this.waiters.keys()].forEach((id) => this.settleWaiter(id, error));
    } finally {
      this.flushing = null;
    }
  }

  /**
   * En un grupo ya lo tienen los demás y falta quien ha cambiado de identidad: sale al aceptarla. Se
   * guardan los últimos, para que un miembro sin aceptar no llene la bandeja.
   */
  private async keepForUntrusted(item: Outgoing): Promise<void> {
    item.failed = true;
    await this.deps.store.saveOutgoing(item);
    const kept = this.outbox.filter(isHeldForUntrusted);
    for (const old of kept.slice(0, -OUTBOX_MAX)) await this.dropOutgoing(old);
  }

  /**
   * No hay conexión: se queda todo como está hasta la próxima vez. Lo que no es un mensaje (una
   * reacción, borrar para todos) ya se ve hecho en este móvil.
   */
  private async postpone(): Promise<void> {
    for (const item of this.outbox) {
      if (!item.applied && !VISIBLE.has(item.content.kind)) await this.applyOutgoing(item);
      await this.deps.store.saveOutgoing(item);
    }
    [...this.waiters.keys()].forEach((id) => this.settleWaiter(id));
    this.notify();
  }

  private settleWaiter(id: string, error?: unknown): void {
    const waiter = this.waiters.get(id);
    this.waiters.delete(id);
    if (error === undefined) waiter?.resolve();
    else waiter?.reject(error);
  }

  private async dropOutgoing(item: Outgoing): Promise<void> {
    this.outbox = this.outbox.filter((other) => other !== item);
    await this.deps.store.deleteOutgoing(item.id);
    if (item.file) await this.deps.files.release(item.file.uri);
    this.notify();
  }

  /** Reintenta un pendiente que falló, o lo descarta. */
  async retryPending(id: string): Promise<void> {
    await this.retry((item) => item.id === id);
  }

  private async retry(which: (item: Outgoing) => boolean): Promise<void> {
    for (const item of this.outbox.filter((i) => i.failed && which(i))) {
      delete item.failed;
      await this.deps.store.saveOutgoing(item);
    }
    this.notify();
    await this.flushPending();
  }

  async discardPending(id: string): Promise<void> {
    const item = this.outbox.find((other) => other.id === id);
    if (item) await this.dropOutgoing(item);
  }

  chat = async (peerId: string): Promise<ChatSettings> =>
    (await this.deps.store.getChat(peerId)) ?? defaultChatSettings(peerId);

  /** Activa o quita los mensajes temporales para los dos o para todo el grupo (MSG-06). */
  setTimer = (peerId: string, mode: ModeKey, seconds: DisappearingTimer | null) =>
    this.send(peerId, mode, { kind: 'timer', seconds });

  preferences = (): Promise<Preferences> => this.deps.store.loadPreferences();

  async setReadReceipts(readReceipts: boolean): Promise<void> {
    await this.updatePreferences({ readReceipts });
    this.notify();
  }

  /** Cambia el código secreto: hace falta el actual. false si no es ese. */
  async changeSecretCode(current: string, next: string): Promise<boolean> {
    if (!(await this.knowsCode(current))) return false;
    await this.setSecretCode(next);
    return true;
  }

  private async knowsCode(code: string): Promise<boolean> {
    const { secretCode } = await this.preferences();
    if (!secretCode) return false;
    await initCrypto();
    return verifyPassword(secretCode, code.normalize('NFKC'));
  }

  /** Guarda el código secreto como hash Argon2id: el código no se guarda nunca (MSG-07). */
  async setSecretCode(code: string): Promise<void> {
    await initCrypto();
    const secretCode = hashPassword(code.normalize('NFKC'));
    await this.updatePreferences({ secretCode });
    this.notify();
  }

  async setHidden(peerId: string, hidden: boolean): Promise<void> {
    if (hidden && !(await this.preferences()).secretCode) throw new Error('Falta el código');
    await this.updateChat(peerId, { hidden });
  }

  /** Muestra los chats ocultos si el código es el correcto. */
  async reveal(code: string): Promise<boolean> {
    if (!(await this.knowsCode(code))) return false;
    this.revealed = true;
    this.notify();
    return true;
  }

  hideAgain(): void {
    if (!this.revealed) return;
    this.revealed = false;
    this.notify();
  }

  get showingHidden(): boolean {
    return this.revealed;
  }

  /** ¿Está este chat tras el código ahora mismo? */
  async isHidden(peerId: string): Promise<boolean> {
    return !this.revealed && !!(await this.deps.store.getChat(peerId))?.hidden;
  }

  /** Solicitudes de desconocidos: no saben si las has leído hasta que las aceptas (MSG-33). */
  async requests(mode: ModeKey): Promise<Conversation[]> {
    const { waiting } = await this.inbox(mode);
    return waiting;
  }

  /**
   * Las conversaciones de un modo, separadas en aceptadas y solicitudes. En un modo con regla propia
   * (un match) los chats de dos no pasan por Solicitudes; los grupos, siempre.
   */
  private async inbox(mode: ModeKey) {
    const chats = new Map((await this.deps.store.listChats()).map((c) => [c.peerId, c]));
    const groups = new Set((await this.deps.store.listGroups()).map((g) => g.id));
    const ruled = !!this.rules(mode).allows;
    const all = this.withPending(mode, await this.deps.store.listConversations(mode));
    const isWaiting = ({ peerId }: Conversation) =>
      chats.get(peerId)?.accepted === false && (!ruled || groups.has(peerId));
    return {
      waiting: all.filter(isWaiting),
      accepted: all.filter((c) => !isWaiting(c)),
      chats,
    };
  }

  /** Lo escrito sin conexión también está en la bandeja, aunque sea lo primero de un chat (UX-23). */
  private withPending(mode: ModeKey, saved: Conversation[]): Conversation[] {
    const rows = new Map(saved.map((c) => [c.peerId, c]));
    for (const { peerId, content } of this.waitingToLeave()) {
      if (content.mode !== mode) continue;
      const last = this.toStored(this.accountId, peerId, content);
      rows.set(peerId, {
        peerId,
        mode,
        last,
        unread: rows.get(peerId)?.unread ?? 0,
        pending: true,
      });
    }
    return [...rows.values()].sort((a, b) => b.last.sentAt.localeCompare(a.last.sentAt));
  }

  accept = (peerId: string) => this.updateChat(peerId, { accepted: true });

  /** Lo que se estaba escribiendo en un chat, para seguir al volver (también tras cerrar la app). */
  draft = async (peerId: string): Promise<string> =>
    (await this.preferences()).drafts?.[peerId] ?? '';

  async saveDraft(peerId: string, text: string): Promise<void> {
    if ((await this.draft(peerId)) === text) return;
    await this.change(async () => {
      const saved = await this.preferences();
      const drafts = setOrDelete(saved.drafts ?? {}, peerId, text.trim() ? text : null);
      await this.deps.store.savePreferences({ ...saved, drafts });
    });
    this.notify();
  }

  /**
   * ¿Es alguien con quien ya se habla? En los modos con regla propia, un match; en un grupo, que lo
   * hayas aceptado. Si no se sabe, no.
   */
  knows = async (peerId: string, mode: ModeKey): Promise<boolean> => {
    const { allows } = this.rules(mode);
    const group = await this.deps.store.getGroup(peerId);
    if (allows && !group) return allows(peerId).catch(() => false);
    return (await this.deps.store.getChat(peerId))?.accepted ?? !!group;
  };

  /** ¿Se le puede llamar? En un grupo, si se puede escribir; con una persona, si no es una solicitud. */
  async canCall(peerId: string, mode: ModeKey): Promise<boolean> {
    const group = await this.deps.store.getGroup(peerId);
    if (group && !canSend(group, this.accountId)) return false;
    if (this.rules(mode).allows && !group) return true;
    return (await this.deps.store.getChat(peerId))?.accepted !== false;
  }

  /**
   * Borra la solicitud y sus mensajes; si vuelve a escribir, llega otra solicitud. De un grupo,
   * además, se deja de formar parte en este móvil sin decírselo a nadie.
   */
  async decline(peerId: string, mode: ModeKey): Promise<void> {
    await this.forget(mode, peerId);
    await this.updateGroupRecord(peerId, (group) => ({ ...group, left: true }));
    await this.updateChat(peerId, { accepted: false });
  }

  /** Borra de este móvil una conversación de un modo con sus archivos y lo que estaba por salir. */
  async forget(mode: ModeKey, peerId: string): Promise<void> {
    for (const item of this.waitingToLeave()) {
      if (item.peerId === peerId && item.content.mode === mode) await this.dropOutgoing(item);
    }
    await this.saveDraft(peerId, '');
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
      for (const { peerId } of await this.deps.store.listConversations(mode)) {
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
    const id = newGroupId(this.now().getTime());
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
    const { mode, left: _left, changeId: _change, ...state } = current;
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
    // El sistema vacía la caché de la cámara y la grabadora: se guarda una copia hasta que salga.
    const kept = { ...file, uri: await this.deps.files.keep(uri) };
    // Aún no tiene id ni clave: los pone la subida, justo antes de enviarlo.
    const attachment: AttachmentPointer = { ...meta, id: '', key: '', size: 0 };
    const body = {
      kind: 'attachment' as const,
      attachment,
      ...(options.caption ? { caption: options.caption } : {}),
      ...(options.viewOnce ? { viewOnce: true } : {}),
    };
    await this.send(peerId, mode, body, kept);
  }

  react = (m: StoredMessage, emoji: ReactionEmoji | null) =>
    this.send(m.peerId, m.mode, { kind: 'reaction', targetId: m.id, emoji });

  async edit(m: StoredMessage, text: string): Promise<void> {
    if (!this.canEdit(m)) throw new EditExpiredError();
    await this.send(m.peerId, m.mode, { kind: 'edit', targetId: m.id, text });
  }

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
    const { type } = m.body.attachment;
    await this.removeFile(m);
    await this.updateMessage(m.id, (now) => ({ ...now, body: { kind: 'opened', type } }));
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
    const { accepted, chats } = await this.inbox(mode);
    return accepted.filter((c) => this.revealed || !chats.get(c.peerId)?.hidden);
  }

  /** Los últimos mensajes de un chat; el resto se pide ampliando `limit`. */
  thread = (mode: ModeKey, peerId: string, limit = THREAD_PAGE): Promise<StoredMessage[]> =>
    this.deps.store.recentMessages(mode, peerId, limit);

  message = (id: string) => this.deps.store.getMessage(id);

  /**
   * Marca el chat como leído. Si los dos tienen activadas las confirmaciones y el chat no es una
   * solicitud, se lo dice al contacto (MSG-34). En los grupos no se confirma la lectura.
   */
  async markRead(mode: ModeKey, peerId: string): Promise<void> {
    const marked = await this.deps.store.markRead(mode, peerId);
    if (!marked.length) return;
    this.notify();
    const unread = marked.filter((m) => !m.mine && m.body.kind !== 'system');
    const [chat, prefs, group] = await Promise.all([
      this.chat(peerId),
      this.preferences(),
      this.group(peerId),
    ]);
    if (!unread.length || group || !chat.accepted || !prefs.readReceipts) return;
    // El contrato admite hasta 500 por aviso: si hay más, van en varios (PERF-09).
    for (let from = 0; from < unread.length; from += READ_BATCH) {
      const targetIds = unread.slice(from, from + READ_BATCH).map((m) => m.id);
      await this.send(peerId, mode, { kind: 'read', targetIds });
    }
  }

  /** Abre un adjunto: lo baja y lo descifra la primera vez. */
  openAttachment = (pointer: AttachmentPointer) => this.deps.files.download(pointer);

  async saveTranscript(m: StoredMessage, transcript: string): Promise<void> {
    await this.updateMessage(m.id, (now) => ({ ...now, transcript }));
  }

  /** Para descargar los datos: los chats ocultos solo entran tras escribir el código (MSG-07). */
  async allMessages(): Promise<StoredMessage[]> {
    return this.withoutHidden(await this.deps.store.allMessages());
  }

  /** Llamadas y enlaces de un modo. Las de Citas y las de chats ocultos no se asoman a los demás. */
  async callHistory(mode: ModeKey): Promise<CallRecord[]> {
    const calls = await this.withoutHidden(await this.calls());
    return calls.filter((c) => (c.mode === 'dating') === (mode === 'dating'));
  }

  private async withoutHidden<T extends { peerId: string }>(items: T[]): Promise<T[]> {
    if (this.revealed) return items;
    const chats = await this.deps.store.listChats();
    const hidden = new Set(chats.filter((c) => c.hidden).map((c) => c.peerId));
    return items.filter((item) => !hidden.has(item.peerId));
  }

  /** Lo que se guarda en la copia: ni los temporales ni lo de una sola vez, que nacen para borrarse. */
  async history(): Promise<History> {
    const { store } = this.deps;
    const { secretCode } = await this.preferences();
    return {
      messages: (await store.allMessages()).filter((m) => !m.expiresAt && !isUnopened(m)),
      groups: await store.listGroups(),
      chats: await store.listChats(),
      ...(secretCode ? { secretCode } : {}),
    };
  }

  /** Recupera el historial de una copia: lo que ya existe en este móvil no se duplica ni se pisa. */
  async restore({ messages, groups, chats, secretCode }: History): Promise<void> {
    const { store } = this.deps;
    if (secretCode && !(await this.preferences()).secretCode) {
      await this.updatePreferences({ secretCode });
    }
    for (const group of groups) {
      if (!(await store.getGroup(group.id))) await store.saveGroup(group);
    }
    for (const chat of chats) {
      const current = await store.getChat(chat.peerId);
      // Quien haya escrito antes de restaurar está como solicitud: si ya se le conocía, deja de serlo.
      if (!current?.accepted) await store.saveChat(chat);
    }
    await store.saveMessages(messages);
    for (const group of groups) await this.releaseHeld(group.id);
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
    await this.updatePreferences({
      unreadableFrom: [...this.unreadableFrom],
      newDeviceOf: [...this.newDeviceOf],
    });
  }

  private updatePreferences(change: Partial<Preferences>): Promise<void> {
    return this.change(async () =>
      this.deps.store.savePreferences({ ...(await this.preferences()), ...change }),
    );
  }

  /** Una lectura y su escritura, sin que otra se cuele en medio. */
  private change<T>(run: () => Promise<T>): Promise<T> {
    const next = this.changes.then(run, run);
    this.changes = next.catch(() => undefined);
    return next;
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
    // Lo que no le había llegado por eso sale ahora, y lo que envió estaba retenido: ya se puede abrir.
    await this.retry((item) => item.peerId === peerId || !!item.waiting?.includes(peerId));
    await this.sync();
  }

  private envelope(body: ChatBody, mode: ModeKey, groupId?: string): ChatContent {
    const now = this.now();
    const head = { v: 1, id: uuidv7(now.getTime()), sentAt: now.toISOString(), mode } as const;
    const content = { ...body, ...head, ...(groupId ? { groupId } : {}) } as ChatContent;
    // Lo que el contrato no admite lo tirarían los demás móviles sin que nadie se enterase (UX-06).
    // A un adjunto le faltan todavía los datos de la subida: se comprueba al enviarlo.
    if (content.kind !== 'attachment') ChatContentSchema.parse(content);
    return content;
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

  /**
   * Cambia el grupo aquí y lo manda a los miembros de antes y de después: así los quitados se
   * enteran. Primero aquí: si el envío se queda a medias, este móvil no va por detrás del resto y lo
   * que falta sale de la bandeja de salida (ROB-03).
   */
  private async publishGroup(current: GroupState | null, next: GroupState, mode: ModeKey) {
    const content = this.envelope({ kind: 'group', group: next }, mode, next.id);
    const waiting = [
      ...new Set([...(current ? memberIds(current) : []), ...memberIds(next), this.accountId]),
    ];
    await this.apply(this.accountId, next.id, content);
    await this.enqueue({ peerId: next.id, content, waiting, applied: true });
  }

  /** En un grupo escribe y llama quien es miembro y, si solo escriben los administradores, quien lo es. */
  private mayPost(group: GroupRecord, senderId: string, body: ChatBody | ChatContent) {
    return speaks(body) ? canSend(group, senderId) : !group.left && isMember(group, senderId);
  }

  private async fetchAll() {
    const { messages, identityChanges, unreadableFrom } = await this.client.fetch();
    identityChanges.forEach((id) => this.identityChanges.add(id));
    unreadableFrom.forEach((id) => this.unreadableFrom.add(id));
    if (unreadableFrom.length) await this.saveNotices();
    const added = await this.noteNewDevices();
    for (const { id, senderId, content, serverTimestamp } of messages) {
      const peerId =
        content.groupId ??
        (senderId === this.accountId ? (content.conversationWith ?? senderId) : senderId);
      const sentAt = trustedTime(content.sentAt, serverTimestamp);
      try {
        await this.apply(senderId, peerId, { ...content, sentAt });
      } catch (error) {
        // Un contenido que no se entiende se suelta y no frena lo que viene detrás (SEC-01). Un
        // fallo del almacén, en cambio, corta: lo no confirmado sale otra vez en la próxima.
        if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
      }
      // Ya está guardado en el móvil: deja de estar pendiente en el cliente.
      await this.client.settle([id]);
    }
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
    if ((await this.deps.store.getChat(senderId))?.accepted) return true;
    return !(await this.closedTo(mode));
  }

  /** Aplica un contenido, propio o ajeno, al historial local. */
  private async apply(senderId: string, peerId: string, received: ChatContent): Promise<void> {
    if (received.kind === 'group') return this.applyGroup(senderId, received);
    if (received.kind === 'groupRequest') return this.answerGroupRequest(senderId, received);
    const group = received.groupId ? await this.deps.store.getGroup(received.groupId) : null;
    if (received.groupId && !group) return this.awaitGroup(senderId, peerId, received);
    if (group && !this.mayPost(group, senderId, received)) return;
    // El modo de un grupo es el suyo, diga lo que diga el mensaje: así no se cuela en otra bandeja.
    const content = group ? { ...received, mode: group.mode } : received;
    const direct = !group && senderId !== this.accountId;
    const allowed = direct ? await this.allowedIn(content.mode, peerId) : null;
    if (allowed === false) return;
    const chat = direct ? await this.deps.store.getChat(peerId) : null;
    if (direct && !chat?.accepted && (await this.closedTo(content.mode))) {
      // Una solicitud que ya estaba sigue; una borrada, o alguien nuevo, no entra.
      if (!(await this.deps.store.recentMessages(content.mode, peerId, 1)).length) return;
    }
    if (allowed === null && direct && !chat && opensChat(content)) {
      await this.updateChat(peerId, { accepted: false });
    }
    if (
      'targetId' in content &&
      content.targetId &&
      !(await this.deps.store.getMessage(content.targetId))
    ) {
      const { id, targetId } = content;
      return this.deps.store.hold({ id, targetId, senderId, peerId, content });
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
        return this.updateGroupRecord(peerId, (g) => ({
          ...g,
          labels: setOrDelete(g.labels, senderId, content.label),
        }));
      case 'call':
        if (senderId !== this.accountId)
          this.callListeners.forEach((l) => l({ senderId, peerId, content }));
        return;
      case 'timer':
        if (group && !canRename(group, senderId)) return;
        await this.updateChat(peerId, { timer: content.seconds });
        return this.saveNotice(senderId, peerId, content, {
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
        if (!group) return;
        await this.updateGroupRecord(peerId, (g) => ({
          ...withoutMember(g, senderId),
          left: g.left || senderId === this.accountId,
        }));
        return this.saveNotice(senderId, peerId, content, {
          kind: 'system',
          event: 'left',
          actorId: senderId,
          targetIds: [],
        });
      default:
        return this.saveStored(this.toStored(senderId, peerId, content));
    }
  }

  /** Un contenido que se ve en el chat, como se guarda en este móvil. */
  private toStored(senderId: string, peerId: string, content: ChatContent): StoredMessage {
    const {
      v: _v,
      id,
      sentAt,
      mode,
      conversationWith: _c,
      groupId: _g,
      replyTo,
      forwarded,
      expiresIn,
      ...body
    } = content as Extract<ChatContent, { expiresIn?: unknown }>;
    const mine = senderId === this.accountId;
    return {
      id,
      peerId,
      senderId,
      mode,
      mine,
      sentAt,
      read: mine,
      body: body as MessageBody,
      reactions: {},
      ...(replyTo ? { replyTo } : {}),
      ...(forwarded ? { forwarded } : {}),
      ...(expiresIn
        ? { expiresAt: new Date(Date.parse(sentAt) + expiresIn * 1000).toISOString() }
        : {}),
    };
  }

  /** Un aviso centrado del chat: quién ha hecho qué. */
  private saveNotice(
    senderId: string,
    peerId: string,
    { id, sentAt, mode }: Pick<ChatContent, 'id' | 'sentAt' | 'mode'>,
    body: MessageBody,
  ) {
    const mine = senderId === this.accountId;
    return this.saveStored({
      id,
      peerId,
      senderId,
      mode,
      mine,
      sentAt,
      read: mine,
      body,
      reactions: {},
    });
  }

  private async saveStored(message: StoredMessage) {
    const { id, senderId, peerId } = message;
    // El id lo pone quien escribe: repetir el de otro mensaje no puede taparlo (SEC-17).
    const existing = await this.deps.store.getMessage(id);
    const clash = existing && (existing.senderId !== senderId || existing.peerId !== peerId);
    await this.deps.store.saveMessages([clash ? { ...message, id: uuidv7() } : message]);
    this.notify();
    if (!clash) await this.releaseHeld(id);
  }

  /** Lo que llegó antes que este mensaje o este grupo ya tiene dónde aplicarse (ROB-08). */
  private async releaseHeld(targetId: string) {
    for (const { senderId, peerId, content } of await this.deps.store.takeHeld(targetId)) {
      await this.apply(senderId, peerId, content);
    }
  }

  /**
   * Un mensaje de un grupo que este móvil no conoce (recién estrenado, o el mensaje ha adelantado a
   * la creación): se guarda y se pide el grupo a quien lo ha mandado, una vez (ROB-07).
   */
  private async awaitGroup(senderId: string, groupId: string, content: ChatContent) {
    await this.deps.store.hold({
      id: content.id,
      targetId: groupId,
      senderId,
      peerId: groupId,
      content,
    });
    if (senderId === this.accountId || this.requestedGroups.has(groupId)) return;
    this.requestedGroups.add(groupId);
    const request = this.envelope({ kind: 'groupRequest' }, content.mode, groupId);
    await this.client.sendToMany([senderId], request);
  }

  /** Solo se le dice cómo es el grupo a quien ya consta como miembro, y una vez por arranque. */
  private async answerGroupRequest(senderId: string, { groupId }: Content<'groupRequest'>) {
    const group = await this.deps.store.getGroup(groupId);
    const key = `${groupId}:${senderId}`;
    if (!group || group.left || senderId === this.accountId || !isMember(group, senderId)) return;
    if (this.answeredRequests.has(key)) return;
    this.answeredRequests.add(key);
    const { mode, left: _left, changeId: _change, ...state } = group;
    await this.client.sendToMany(
      [senderId],
      this.envelope({ kind: 'group', group: state }, mode, groupId),
    );
  }

  /** Crear o cambiar un grupo: cada miembro comprueba que quien lo cambia tiene permiso. */
  private async applyGroup(senderId: string, content: Content<'group'>) {
    const next = content.group;
    const current = await this.deps.store.getGroup(next.id);
    if (content.groupId !== next.id) return;
    if (!this.acceptsGroup(current, next, senderId, content.id)) return;
    if (!current && !(await this.mayInvite(senderId, content.mode))) return;
    if (!current && senderId !== this.accountId) {
      // Que te meta en un grupo alguien a quien no conoces también es una solicitud (SEC-03).
      const accepted = await this.knows(senderId, content.mode);
      if (!accepted) await this.updateChat(next.id, { accepted });
    }
    await this.deps.store.saveGroup({
      ...next,
      labels: mergeLabels(current, next),
      mode: current?.mode ?? content.mode,
      left: !isMember(next, this.accountId),
      changeId: content.id,
    });
    for (const body of systemEvents(current, next, senderId)) {
      await this.saveNotice(senderId, next.id, { ...content, id: uuidv7() }, body);
    }
    this.notify();
    if (!current) await this.releaseHeld(next.id);
  }

  private acceptsGroup(
    current: GroupRecord | null,
    next: GroupState,
    senderId: string,
    changeId: string,
  ): boolean {
    if (!current) {
      // Lo hemos pedido nosotros: basta con que quien contesta sea miembro.
      const answer = this.requestedGroups.has(next.id) && isMember(next, senderId);
      return (
        allowedCreation(next, senderId, this.accountId) ||
        (answer &&
          allowedCreation(
            { ...next, revision: 1, settings: DEFAULT_GROUP_SETTINGS },
            senderId,
            this.accountId,
          ))
      );
    }
    // Dos administradores han cambiado el grupo a la vez: en todos los móviles gana el mismo.
    const tie = next.revision === current.revision && !!current.changeId;
    if (tie) return changeId < current.changeId! && isAdmin(current, senderId);
    return allowedChange(current, next, senderId);
  }

  private async updateGroupRecord(id: string, update: (g: GroupRecord) => GroupRecord) {
    await this.change(async () => {
      const group = await this.deps.store.getGroup(id);
      if (group) await this.deps.store.saveGroup(update(group));
    });
    this.notify();
  }

  /**
   * Solo se cambia un mensaje de la misma conversación; quien edita o borra tiene que ser su autor
   * (`change` devuelve null si no se cumple). Los avisos del grupo no se tocan.
   */
  private updateTarget(
    targetId: string,
    peerId: string,
    change: (m: StoredMessage) => StoredMessage | null,
  ) {
    return this.updateMessage(targetId, (m) =>
      m.peerId === peerId && m.body.kind !== 'deleted' && m.body.kind !== 'system'
        ? change(m)
        : null,
    );
  }

  /** Cambia un mensaje tal como está ahora en el móvil, no como lo tenía la pantalla. */
  private async updateMessage(id: string, update: (m: StoredMessage) => StoredMessage | null) {
    const changed = await this.change(async () => {
      const before = await this.deps.store.getMessage(id);
      const next = before && update(before);
      if (!before || !next) return false;
      await this.deps.store.updateMessage(next);
      // Borrado para todos: su copia descifrada también se va (SEC-15).
      if (next.body.kind === 'deleted') await this.removeFile(before);
      return true;
    });
    if (changed) this.notify();
  }

  isAdminOf = (group: GroupRecord) => isAdmin(group, this.accountId);

  private async updateChat(peerId: string, change: Partial<Omit<ChatSettings, 'peerId'>>) {
    const changed = await this.change(async () => {
      const chat = await this.deps.store.getChat(peerId);
      const next = { ...(chat ?? defaultChatSettings(peerId)), ...change };
      if (chat && JSON.stringify(chat) === JSON.stringify(next)) return false;
      await this.deps.store.saveChat(next);
      return true;
    });
    if (changed) this.notify();
  }

  /** Borra la copia local descifrada de un adjunto, si la hay. */
  private async removeFile(m: StoredMessage) {
    if (m.body.kind === 'attachment') await this.deps.files.remove(m.body.attachment);
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  /**
   * Cada aviso hace releer a las pantallas. Mientras se descarga, los avisos seguidos se juntan: con
   * uno por mensaje, volver tras un día sin conexión dejaba la app parada (PERF-05).
   */
  private notify() {
    if (!this.syncing) return this.tellListeners();
    this.notifyTimer ??= setTimeout(() => this.tellListeners(), NOTIFY_MS);
  }

  private tellListeners() {
    if (this.notifyTimer) clearTimeout(this.notifyTimer);
    this.notifyTimer = null;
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

const isUnopened = (m: StoredMessage) => m.body.kind === 'attachment' && isViewOnce(m);

const validChoices = (choices: number[], options: number, multiple: boolean) =>
  new Set(choices).size === choices.length &&
  choices.every((c) => c < options) &&
  (multiple || choices.length <= 1);

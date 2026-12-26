import {
  ATTACHMENT_RETENTION_DAYS,
  AttachmentPointerSchema,
  ChatContentSchema,
  EDIT_WINDOW_MS,
  MAX_GROUP_REVISION,
  MAX_REPORT_TEXT,
  MAX_FORWARD_SCORE,
  MODES,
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
import { MessagingClient, type MessagingApi, type ReceivedMessage } from '@lumen/messaging/client';
import type { AttachmentFiles } from './attachments';
import {
  allowedCreation,
  canRename,
  canSend,
  changeBetween,
  changesIn,
  DEFAULT_GROUP_SETTINGS,
  isAdmin,
  isMember,
  joined,
  memberIds,
  newGroupId,
  permits,
  SAME_TIME_MS,
  type SignedChange,
  systemEvents,
  timeAfter,
  withChange,
  withoutMember,
} from './groups';
import { Outbox } from './outbox';
import { People } from './people';
import {
  EditExpiredError,
  FileExpiredError,
  isTransient,
  isUntrusted,
  NotSavedError,
} from './sendFailure';
import {
  chatFinder,
  chatKey,
  defaultChatSettings,
  isMessage,
  isViewOnce,
  type CallRecord,
  type ChatSettings,
  type ChatRow,
  type Conversation,
  type GroupRecord,
  type Held,
  type History,
  type MessageBody,
  type MessagingStore,
  type Outgoing,
  type OutgoingFile,
  type PendingMessage,
  type Preferences,
  type StoredMessage,
} from './store';

export type { OutgoingFile };

/** Nombre visible de una persona; siempre tiene al menos su @usuario. */
const nameOf = (p: PublicProfile) => p.displayName ?? `@${p.username}`;

/** En un grupo, falta aceptar la identidad de algún miembro. */
const UNTRUSTED = { code: 'UNTRUSTED_IDENTITY' } as const;

/** Los mensajes que se leen de una vez al abrir un chat o al pedir los anteriores. */
export const THREAD_PAGE = 60;
/** Mensajes por confirmación de lectura, como en el contrato. */
const READ_BATCH = 500;
/** Como mucho, diez avisos por segundo mientras se descarga. */
const NOTIFY_MS = 100;

/** Lo que falta de un adjunto hasta que se sube. */
const NOT_UPLOADED = { id: '', key: '', size: 0 };
/** Una semana antes de que el servidor lo borre: a quien lo reciba le tiene que dar tiempo a abrirlo. */
const REUPLOAD_AFTER_MS = (ATTACHMENT_RETENTION_DAYS - 7) * 86_400_000;
/** Las fotos que envía la app no llegan a esto. */
const AUTO_OPEN_BYTES = 16 * 1024 * 1024;

/** Un reloj mal puesto no ordena los mensajes ni alarga el plazo de edición: manda el del servidor. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;
/** Siempre igual escrita: las horas se ordenan como texto (SEC2-13). */
const utc = (time: string) => new Date(time).toISOString();
const trustedTime = (sentAt: string, serverTimestamp: string) =>
  Math.abs(Date.parse(sentAt) - Date.parse(serverTimestamp)) <= CLOCK_TOLERANCE_MS
    ? utc(sentAt)
    : serverTimestamp;

/** La hora que lleva dentro un id (UUIDv7). */
const uuidTime = (id: string) => parseInt(id.replace('-', '').slice(0, 12), 16);

/** La hora que dice quien lo hizo, sin adelantarse a la del servidor. */
const madeAt = (sentAt: string, serverTimestamp: string) =>
  Date.parse(sentAt) > Date.parse(serverTimestamp) + CLOCK_TOLERANCE_MS
    ? serverTimestamp
    : utc(sentAt);
/** Una llamada retenida por el camino no suena como si fuera de ahora: vale la hora más antigua. */
const timeOf = ({ kind, sentAt }: ChatContent, serverTimestamp: string) =>
  kind === 'group' || kind === 'groupLeave' || kind === 'timer'
    ? madeAt(sentAt, serverTimestamp)
    : kind === 'call' && Date.parse(sentAt) < Date.parse(serverTimestamp)
      ? utc(sentAt)
      : trustedTime(sentAt, serverTimestamp);
/** A cuántos se pregunta cómo está un grupo. */
const ASKED_MEMBERS = 3;
/** Se vuelve a pedir un grupo, y a decir cómo es a quien lo pide otra vez, pasado este tiempo. */
const ANSWER_AGAIN_MS = 10 * 60_000;

/** Lo que se manda de un grupo: sin lo que solo es de este móvil. */
const stateOf = ({
  mode: _m,
  left: _l,
  changeId: _c,
  stamps: _s,
  ...state
}: GroupRecord): GroupState => state;

type Content<K extends ChatContent['kind']> = Extract<ChatContent, { kind: K }>;
/** Avisos por contacto que se guardan en el móvil hasta que se leen. */
export const PEER_NOTICES = ['unreadableFrom', 'newDeviceOf', 'editUndoneIn'] as const;
export type PeerNotice = (typeof PEER_NOTICES)[number];

/** Escribir o llamar: lo que en un grupo puede estar reservado a los administradores. */
const speaks = (body: ChatBody | ChatContent) =>
  isMessage(body) || (body.kind === 'call' && body.action === 'invite');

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
  /** Lo que hace además el modo al denunciar o bloquear a alguien (Citas: deshacer el match). */
  onPart?: (peerId: string) => Promise<void>;
}
export type ModeRulesByMode = Partial<Record<ModeKey, ModeRules>>;

export interface RuntimeDeps {
  accountId: string;
  engine: OlmEngine;
  api: MessagingApi;
  store: MessagingStore;
  files: AttachmentFiles;
  /** Perfiles de varias cuentas; las que faltan ya no están o hay un bloqueo. */
  profiles: (accountIds: string[]) => Promise<PublicProfile[]>;
  rules?: ModeRulesByMode;
  /** Quita del móvil los avisos programados de un evento. */
  dropReminders?: (messageId: string) => Promise<void>;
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
  private readonly people: People;
  /** Las filas de la bandeja tal como se dieron: la que no cambia no se vuelve a pintar (R5A-03). */
  private readonly rows = new Map<string, { json: string; row: ChatRow }>();
  /** Los mensajes sin la hora de lectura, para quien no la enseña. */
  private readonly unreadCopies = new WeakMap<StoredMessage, StoredMessage>();
  private syncing: Promise<void> | null = null;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  /** Han pedido otra descarga con una en marcha: se repite al terminar. */
  private syncAgain = false;
  private readonly outbox: Outbox;
  /** Grupos cuyo estado se ha pedido, a quién y cuándo. */
  private readonly requestedGroups = new Map<string, { who: Set<string>; at: number }>();
  /** Quién ha contado cada cambio de un grupo que no se puede comprobar. */
  private readonly claims = new Map<string, Set<string>>();
  /** Cuándo se contestó por última vez a cada petición. */
  private readonly answeredRequests = new Map<string, number>();
  /** Los cambios de un grupo van de uno en uno: dos seguidos no parten del mismo estado (GRP2-03). */
  private groupChanges: Promise<unknown> = Promise.resolve();
  /** Leer, cambiar y guardar va de uno en uno: dos cambios a la vez no se pisan (ROB-18). */
  private changes: Promise<unknown> = Promise.resolve();
  /** Sube con cada cambio: las pantallas lo usan para saber cuándo releer. */
  version = 0;
  /** Contactos con identidad nueva: no se les escribe hasta que el usuario lo acepte (SEC-17). */
  readonly identityChanges = new Set<string>();
  /** Contactos de quienes ha llegado un mensaje que no se ha podido descifrar, hasta que se lee el aviso. */
  readonly unreadableFrom = new Set<string>();
  /** Contactos que han añadido un dispositivo y aún no se ha dicho (SEG-44). */
  readonly newDeviceOf = new Set<string>();
  /** Lo que se ha vuelto a guardar mientras se aplicaba lo retenido. */
  private readonly heldAgain = new Set<string>();
  private readonly forgotten = new Map<string, number>();
  /** Mensajes y grupos cuyo retenido se está aplicando ahora. */
  private readonly releasing = new Set<string>();
  /** Chats en los que una edición llegó tarde y se ha deshecho (REG2-06). */
  readonly editUndoneIn = new Set<string>();
  /** Los chats ocultos se ven tras escribir el código, hasta que se vuelven a ocultar (MSG-07). */
  private revealed = false;

  constructor(private readonly deps: RuntimeDeps) {
    this.accountId = deps.accountId;
    this.client = new MessagingClient(deps.accountId, deps.engine, deps.api, deps.store);
    this.people = new People({
      store: deps.store,
      fetch: deps.profiles,
      changed: () => this.notify(),
      now: () => this.now(),
    });
    this.outbox = new Outbox({
      store: deps.store,
      files: deps.files,
      upload: (item) => this.uploadFile(item),
      deliver: (item) => this.deliver(item),
      applyNow: (item) => this.applyOutgoing(item),
      changed: () => this.notify(),
    });
  }

  /** `sync: false` si quien arranca va a pedir la primera descarga por su cuenta. */
  async start({ sync = true }: { sync?: boolean } = {}): Promise<void> {
    await initCrypto();
    await this.client.start();
    const saved = await this.preferences();
    for (const kind of PEER_NOTICES) for (const id of saved[kind] ?? []) this[kind].add(id);
    await this.adoptOldPending();
    await this.outbox.load();
    // Se cerró la app entre apuntar el cambio y hacerlo aquí: repetirlo no cambia nada más (R3B-05).
    for (const { peerId, content } of this.outbox.groupChanges()) {
      await this.apply(this.accountId, peerId, content);
    }
    await this.deps.files.sweep(this.outbox.fileUris());
    await this.prunePeople();
    if (sync) await this.sync();
  }

  /** Los textos que las versiones anteriores guardaban en preferencias pasan a la bandeja. */
  private async adoptOldPending(): Promise<void> {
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
    const drafts: Record<string, string> = {};
    let renamed = false;
    for (const [key, text] of Object.entries(preferences.drafts ?? {})) {
      // Antes no decían de qué modo eran: el del chat que haya con esa persona (R3A-10).
      renamed ||= !key.includes(':');
      drafts[key.includes(':') ? key : `${await this.modeOf(key)}:${key}`] = text;
    }
    if (pending || renamed) await store.savePreferences({ ...preferences, drafts });
  }

  private async modeOf(peerId: string): Promise<ModeKey> {
    for (const mode of MODES)
      if ((await this.deps.store.recentMessages(mode, peerId, 1)).length) return mode;
    return 'social';
  }

  /**
   * Borra del móvil los mensajes temporales caducados y sus archivos (MSG-06). También lo que no se ve:
   * lo que aún esperaba a alguien sin aceptar, y lo retenido que nunca encajó (R6B-01, R6B-08).
   */
  async purgeExpired(): Promise<void> {
    const now = this.now().getTime();
    const over = (content: ChatContent) =>
      'expiresIn' in content &&
      !!content.expiresIn &&
      Date.parse(content.sentAt) + content.expiresIn * 1000 <= now;
    await this.outbox.dropWhere(({ applied, content }) => !!applied && over(content));
    await this.dropHeld(
      ({ content }) => over(content) || now - Date.parse(content.sentAt) > HELD_MS,
    );
    const expired = await this.deps.store.expiredMessages(this.now().toISOString());
    if (!expired.length) return;
    await this.deleteWithFiles(expired);
    this.notify();
  }

  private async dropHeld(which: (held: Held) => boolean): Promise<void> {
    const { store } = this.deps;
    for (const held of (await store.allHeld()).filter(which)) await store.dropHeld(held.id);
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
    this.people.retry();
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
    const { timer, accepted } = await this.chat(peerId, mode);
    // Quien manda una solicitud no sabe si la has leído hasta que la aceptas (PRI2-04).
    if (!accepted && ANSWERS.has(body.kind)) throw new Error('Es una solicitud sin aceptar');
    const timed = timer && isMessage(body) ? { ...body, expiresIn: timer } : body;
    const content = this.envelope(timed as ChatBody, group?.mode ?? mode, group?.id);
    // Un aviso de llamada solo vale ahora: si no sale, no se guarda para luego.
    if (content.kind === 'call') {
      const call: Outgoing = { id: content.id, seq: 0, peerId, content };
      return this.deliver(call).catch((error: unknown) => {
        // En un grupo basta con que le haya llegado a alguien.
        if (!call.applied) throw error;
      });
    }
    await this.outbox.add({ peerId, content, file });
  }

  /**
   * Reparte la clave nueva de una llamada en curso, a todos o solo a esas personas. Devuelve a quién no
   * le ha llegado, para insistir.
   */
  async shareCallKey(
    peerId: string,
    mode: ModeKey,
    body: ChatBody,
    only?: string[],
  ): Promise<string[]> {
    const group = await this.deps.store.getGroup(peerId);
    const content = this.envelope(body, group?.mode ?? mode, group?.id);
    const waiting = group ? (only ?? memberIds(group)) : undefined;
    const call: Outgoing = { id: content.id, seq: 0, peerId, content, waiting };
    return this.deliver(call).then(
      () => [],
      () => call.waiting ?? [peerId],
    );
  }

  /** Cifra y manda un contenido ya montado, y lo aplica en local como si hubiera llegado. */
  private async deliver(item: Outgoing): Promise<void> {
    if (item.content.kind === 'edit') await this.checkEditInTime(item);
    // Un temporal que ha esperado empieza a contar cuando sale: si no, llegaría ya caducado.
    if (isMessage(item.content) && 'expiresIn' in item.content && !item.applied) {
      item.content = { ...item.content, sentAt: this.now().toISOString() };
    }
    const group = await this.deps.store.getGroup(item.peerId);
    // Quién lo recibe se decide al salir: el grupo puede haber cambiado mientras esperaba (GRP2-09).
    const waiting =
      group && isMessage(item.content)
        ? this.recipients(item, group)
        : (item.waiting ?? (group && memberIds(group)));
    const serverTimestamp = waiting
      ? await this.deliverToGroup(item, waiting)
      : await this.deliverToPeer(item);
    // Ya ha salido: un fallo al guardarlo aquí no es un rechazo.
    await this.applyOutgoing(item, serverTimestamp).catch(() => {
      throw new NotSavedError();
    });
  }

  /**
   * Una edición que ha esperado más de la cuenta la descartarían los demás móviles: se deshace aquí
   * también y se avisa, en vez de enseñar un texto que nadie más ve (REG2-06).
   */
  private async checkEditInTime(item: Outgoing): Promise<void> {
    if (item.content.kind !== 'edit') return;
    const { targetId, sentAt } = item.content;
    const target = await this.deps.store.getMessage(targetId);
    const now = this.now().getTime();
    const late =
      now - Date.parse(sentAt) > CLOCK_TOLERANCE_MS &&
      now - Date.parse(target?.sentAt ?? sentAt) > EDIT_WINDOW_MS;
    if (!late) return;
    const { previous } = item;
    if (previous) {
      const later = this.outbox
        .after(item)
        .find(({ content }) => content.kind === 'edit' && content.targetId === targetId);
      // Encima hay otra edición: es ella la que se deshará, hasta lo que había antes de esta.
      if (later) later.previous = previous;
      else {
        await this.updateMessage(targetId, (m) =>
          m.body.kind === 'text'
            ? { ...m, body: { ...m.body, text: previous.text }, editedAt: previous.editedAt }
            : null,
        );
      }
      this.editUndoneIn.add(item.peerId);
      await this.saveNotices();
    }
    throw new EditExpiredError();
  }

  /** Los de ahora, no los de cuando se escribió: ni al expulsado, y sí a quien ha entrado (GRP2-08). */
  private recipients = (item: Outgoing, group: GroupRecord) =>
    item.applied && item.waiting
      ? item.waiting.filter((id) => isMember(group, id))
      : memberIds(group);

  /** Se ha descartado (o borrado su chat) mientras salía: ni se manda ni se enseña (R3A-11). */
  private discarded = (item: Outgoing) => item.content.kind !== 'call' && !this.outbox.has(item);

  private async deliverToPeer(item: Outgoing): Promise<string> {
    const { peerId, content } = item;
    const wanted = () => !this.discarded(item);
    const serverTimestamp = await this.client
      .send(peerId, content, wanted)
      .catch((error: unknown) => {
        // La identidad del contacto ha cambiado: sale el aviso para aceptarla antes de escribirle.
        if (isUntrusted(error)) {
          this.identityChanges.add(peerId);
          this.notify();
        }
        throw error;
      });
    if (await this.noteNewDevices()) this.notify();
    // A quien escribes o llamas ya le conoces: si te contesta o te devuelve la llamada, no es extraño.
    if (speaks(content)) await this.updateChat(peerId, content.mode, { accepted: true });
    return serverTimestamp;
  }

  /**
   * A cada miembro que falta. Si alguno no se puede ahora, lo que falta queda apuntado y se repite
   * solo a ellos; los demás ya lo tienen y aquí ya se ve.
   */
  private async deliverToGroup(item: Outgoing, waiting: string[]): Promise<string> {
    const group = await this.deps.store.getGroup(item.peerId);
    // Lo escrito antes de salir del grupo por voluntad propia sale igual, delante de la salida (R3B-09).
    const leftByChoice = !!group?.left && group.stamps?.[this.accountId]?.by === this.accountId;
    const may = !group || leftByChoice || this.mayPost(group, this.accountId, item.content);
    if (!item.applied && !may) throw new Error('Sin permiso en el grupo');
    const report = await this.client.sendToMany(waiting, item.content, () => !this.discarded(item));
    report.untrusted.forEach((id) => this.identityChanges.add(id));
    if ((await this.noteNewDevices()) || report.untrusted.length) this.notify();
    const { failed, untrusted, serverTimestamp } = report;
    if (failed.length || untrusted.length) {
      // Aquí ya se ve si le ha llegado a alguien o si solo falta aceptar la identidad de alguien.
      if (serverTimestamp || !failed.length) {
        await this.applyOutgoing(item, serverTimestamp ?? undefined);
      }
      if (item.applied) item.waiting = [...untrusted, ...failed.map((f) => f.accountId)];
      // Manda lo que se arregla solo; después, lo que se arregla aceptando una identidad.
      const errors = failed.map((f) => f.error);
      throw errors.find(isTransient) ?? (untrusted.length ? UNTRUSTED : errors[0]);
    }
    return serverTimestamp ?? item.content.sentAt;
  }

  private async applyOutgoing(item: Outgoing, serverTimestamp?: string): Promise<void> {
    if (item.applied || this.discarded(item)) return;
    // Lo que se cuenta a los otros móviles ya está hecho en este.
    if (item.content.kind === 'own') return void (item.applied = true);
    if (item.content.kind === 'edit') {
      const before = await this.deps.store.getMessage(item.content.targetId);
      if (before?.body.kind === 'text') {
        item.previous = { text: before.body.text, editedAt: before.editedAt };
      }
    }
    const sentAt = serverTimestamp ? timeOf(item.content, serverTimestamp) : item.content.sentAt;
    await this.apply(this.accountId, item.peerId, { ...item.content, sentAt });
    item.applied = true;
  }

  /** Sube el adjunto y lo apunta antes de seguir: repetir el envío no lo sube otra vez. */
  private async uploadFile(item: Outgoing): Promise<void> {
    const { content, file } = item;
    if (!file || content.kind !== 'attachment') return;
    const { id, key, size } = await this.deps.files.upload(file.uri);
    // Se ha descartado mientras subía: no sale (REG2-13).
    if (!this.outbox.has(item)) return;
    item.content = { ...content, attachment: { ...content.attachment, id, key, size } };
    ChatContentSchema.parse(item.content);
    delete item.file;
    await this.deps.store.saveOutgoing(item);
    // Quien lo envía ya lo tiene: no hace falta bajarlo para volver a verlo. Lo de una sola vez no se
    // le vuelve a enseñar: guardar una copia sin cifrar sería justo lo que se quería evitar (R6B-06).
    if (content.viewOnce) await this.deps.files.release(file.uri);
    else await this.deps.files.adopt(file.uri, item.content.attachment);
  }

  /** Lo de un chat que espera a salir, para pintarlo desde que se escribe. */
  pendingIn = async (peerId: string, mode: ModeKey): Promise<PendingMessage[]> =>
    this.outbox
      .waiting()
      .filter((item) => item.peerId === peerId && item.content.mode === mode)
      .map((item) => ({
        message: this.toStored(this.accountId, peerId, item.content),
        ...(item.file ? { localUri: this.deps.files.locate(item.file.uri) } : {}),
        failed: !!item.failed,
        leaving: this.outbox.isLeaving(item.id),
      }));

  /** Manda lo pendiente. Se llama sola al volver la conexión. */
  flushPending = (): Promise<void> => this.outbox.flush();

  /** Reintenta un pendiente que falló, o lo descarta. */
  retryPending = (id: string): Promise<void> => this.outbox.retry((item) => item.id === id);

  discardPending = (id: string): Promise<void> => this.outbox.dropWhere((item) => item.id === id);

  /** Los ajustes del chat en un modo: con la misma persona, los de Citas no son los de Social. */
  chat = async (peerId: string, mode: ModeKey): Promise<ChatSettings> => {
    const group = await this.deps.store.getGroup(peerId);
    const saved = await this.deps.store.getChat(group?.mode ?? mode, peerId);
    const chat = saved ?? defaultChatSettings(peerId, group?.mode ?? mode);
    // Con regla propia (un match) no hay solicitudes: si no estuviera permitido, no habría chat.
    return this.rules(mode).allows && !group ? { ...chat, accepted: true } : chat;
  };

  /** Activa o quita los mensajes temporales para los dos o para todo el grupo (MSG-06). */
  setTimer = (peerId: string, mode: ModeKey, seconds: DisappearingTimer | null) =>
    this.send(peerId, mode, { kind: 'timer', seconds });

  preferences = (): Promise<Preferences> => this.deps.store.loadPreferences();

  async setReadReceipts(readReceipts: boolean): Promise<void> {
    await this.updatePreferences({ readReceipts });
    // Lo que esperaba conexión ya no sale (PRI2-14).
    if (!readReceipts) await this.outbox.dropWhere(({ content }) => content.kind === 'read');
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

  async setHidden(peerId: string, mode: ModeKey, hidden: boolean): Promise<void> {
    if (hidden && !(await this.preferences()).secretCode) throw new Error('Falta el código');
    await this.updateChat(peerId, mode, { hidden });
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
  async isHidden(peerId: string, mode: ModeKey): Promise<boolean> {
    return !this.revealed && (await this.chat(peerId, mode)).hidden;
  }

  /** Solicitudes de desconocidos: no saben si las has leído hasta que las aceptas (MSG-33). */
  async requests(mode: ModeKey): Promise<ChatRow[]> {
    return (await this.inbox(mode)).waiting;
  }

  /**
   * Las conversaciones de un modo, separadas en aceptadas y solicitudes. En un modo con regla propia
   * (un match) los chats de dos no pasan por Solicitudes; los grupos, siempre. Los ocultos no salen en
   * ninguna de las dos hasta escribir el código (MSG-07).
   */
  async inbox(mode: ModeKey): Promise<{ waiting: ChatRow[]; accepted: ChatRow[] }> {
    const settings = chatFinder(await this.deps.store.listChats());
    const groups = new Map((await this.deps.store.listGroups()).map((g) => [g.id, g]));
    await this.people.load();
    const ruled = !!this.rules(mode).allows;
    const all = this.withPending(mode, await this.deps.store.listConversations(mode)).filter(
      ({ peerId }) => this.revealed || !settings(mode, peerId)?.hidden,
    );
    const isWaiting = ({ peerId }: Conversation) =>
      settings(mode, peerId)?.accepted === false && (!ruled || groups.has(peerId));
    const named = all.map((c) => this.named(c, groups.get(c.peerId)));
    return {
      waiting: named.filter(isWaiting),
      accepted: named.filter((c) => !isWaiting(c)),
    };
  }

  /** Con los nombres que ya se saben; los que faltan avisan al llegar. */
  private named(chat: Conversation, group?: GroupRecord): ChatRow {
    const { peerId, last } = chat;
    const person = group ? null : this.people.peek(peerId);
    const others = group && !last.mine && last.body.kind !== 'system';
    const author = others ? this.people.peek(last.senderId) : null;
    const row: ChatRow = {
      ...chat,
      isGroup: !!group,
      gone: person === 'gone',
      title: group ? group.name : person && person !== 'gone' ? nameOf(person) : null,
      author: author && author !== 'gone' ? nameOf(author) : null,
    };
    const key = chatKey(chat);
    const json = JSON.stringify(row);
    const before = this.rows.get(key);
    if (before?.json === json) return before.row;
    this.rows.set(key, { json, row });
    return row;
  }

  /** Lo escrito sin conexión también está en la bandeja, aunque sea lo primero de un chat (UX-23). */
  private withPending(mode: ModeKey, saved: Conversation[]): Conversation[] {
    const rows = new Map(saved.map((c) => [c.peerId, c]));
    for (const { peerId, content } of this.outbox.waiting()) {
      if (content.mode !== mode) continue;
      const last = this.toStored(this.accountId, peerId, content);
      rows.set(peerId, {
        peerId,
        mode,
        last,
        unread: rows.get(peerId)?.unread ?? 0,
        // Mientras sale no se dice que espera.
        ...(this.outbox.isLeaving(content.id) ? {} : { pending: true as const }),
      });
    }
    return [...rows.values()].sort((a, b) => b.last.sentAt.localeCompare(a.last.sentAt));
  }

  async accept(peerId: string, mode: ModeKey): Promise<void> {
    await this.updateChat(peerId, mode, { accepted: true });
    this.tellOwn({ action: 'accepted', peerId }, mode);
  }

  /**
   * Lo decidido aquí, para los otros móviles de la cuenta (R3B-06). Leer es continuo y no pregunta
   * cada vez si los hay; lo demás sí, que el otro móvil puede ser de hace un momento.
   */
  private tellOwn(what: Pick<Content<'own'>, 'action' | 'peerId' | 'targetIds'>, mode: ModeKey) {
    if (what.action === 'read' && !this.client.hasSiblings) return;
    const content = this.envelope({ kind: 'own', ...what }, mode);
    // Sin destinatarios: solo la copia para los móviles propios.
    void this.outbox.add({ peerId: this.accountId, content, waiting: [] }).catch(() => undefined);
  }

  /** Ha contestado este móvil: los otros de la cuenta dejan de sonar (R3B-10). */
  async tellAnswered({ callId, video, mode }: Pick<Content<'call'>, 'callId' | 'video' | 'mode'>) {
    const body = { kind: 'call' as const, action: 'answered' as const, callId, video };
    await this.client.sendToMany([], this.envelope(body, mode));
  }

  /** Lo que ha decidido otro móvil de la cuenta. */
  private async applyOwn({ action, peerId, mode, targetIds = [] }: Content<'own'>): Promise<void> {
    if (action === 'accepted') return this.updateChat(peerId, mode, { accepted: true });
    if (action === 'declined') return this.dropRequest(peerId, mode);
    for (const id of targetIds) {
      if (action === 'read') {
        await this.updateMessage(id, (m) => (m.read ? null : { ...m, read: true }));
        continue;
      }
      const seen = await this.deps.store.getMessage(id);
      if (!seen) continue;
      await this.showOpened(seen);
      await this.closeViewOnce(seen);
    }
  }

  /** Lo que se estaba escribiendo en un chat, para seguir al volver (también tras cerrar la app). */
  draft = async (peerId: string, mode: ModeKey): Promise<string> =>
    (await this.preferences()).drafts?.[chatKey({ peerId, mode })] ?? '';

  async saveDraft(peerId: string, mode: ModeKey, text: string): Promise<void> {
    if ((await this.draft(peerId, mode)) === text) return;
    await this.change(async () => {
      const saved = await this.preferences();
      const drafts = setOrDelete(
        saved.drafts ?? {},
        chatKey({ peerId, mode }),
        text.trim() ? text : null,
      );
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
    return (await this.deps.store.getChat(group?.mode ?? mode, peerId))?.accepted ?? !!group;
  };

  /** ¿Se le puede llamar? En un grupo, si se puede escribir; con una persona, si no es una solicitud. */
  async canCall(peerId: string, mode: ModeKey): Promise<boolean> {
    const group = await this.deps.store.getGroup(peerId);
    if (group && !canSend(group, this.accountId)) return false;
    return (await this.chat(peerId, mode)).accepted;
  }

  /**
   * Borra la solicitud y sus mensajes; si vuelve a escribir, llega otra solicitud. De un grupo,
   * además, se deja de formar parte en este móvil sin decírselo a nadie.
   */
  async decline(peerId: string, mode: ModeKey): Promise<void> {
    await this.dropRequest(peerId, mode);
    this.tellOwn({ action: 'declined', peerId }, mode);
  }

  private async dropRequest(peerId: string, mode: ModeKey): Promise<void> {
    await this.forget(mode, peerId);
    await this.updateGroupRecord(peerId, (group) => ({ ...group, left: true }));
    await this.updateChat(peerId, mode, { accepted: false });
  }

  /** Borra de este móvil una conversación de un modo con sus archivos y lo que estaba por salir. */
  async forget(mode: ModeKey, peerId: string): Promise<void> {
    await this.outbox.dropWhere(
      (item) => item.peerId === peerId && item.content.mode === mode && isMessage(item.content),
    );
    const key = chatKey({ peerId, mode });
    this.forgotten.set(key, this.timesForgotten(peerId, mode) + 1);
    await this.saveDraft(peerId, mode, '');
    await this.deps.store.deleteCalls(mode, peerId);
    await this.dropHeld((held) => held.peerId === peerId && held.content.mode === mode);
    const messages = await this.deps.store.listMessages(mode, peerId);
    await this.deleteWithFiles(messages);
    await this.prunePeople();
    this.notify();
  }

  /** Cuántas veces se ha borrado este chat: lo que se estaba escribiendo en él ya no se guarda. */
  timesForgotten = (peerId: string, mode: ModeKey): number =>
    this.forgotten.get(chatKey({ peerId, mode })) ?? 0;

  /** Quien ya no sale en ningún chat, grupo o llamada de este móvil deja de tener su nombre aquí. */
  private async prunePeople(): Promise<void> {
    const { store } = this.deps;
    const used = new Set(this.outbox.waiting().map(({ peerId }) => peerId));
    for (const mode of MODES) {
      for (const { peerId } of await store.listConversations(mode)) used.add(peerId);
    }
    for (const { peerId } of await store.listCalls()) used.add(peerId);
    for (const group of await store.listGroups()) {
      // También quien se fue: sus mensajes siguen ahí.
      const people = [...memberIds(group), ...Object.keys(group.stamps ?? {})];
      if (used.has(group.id)) people.forEach((id) => used.add(id));
    }
    await this.people.keepOnly(used);
  }

  /**
   * Tras denunciar o bloquear a alguien: donde el modo dice que además dejáis de veros (Citas), se
   * hace y se borra el chat (PRI2-09). Devuelve si se ha borrado.
   */
  async partWays(accountId: string, mode: ModeKey): Promise<boolean> {
    const { onPart } = this.rules(mode);
    if (!onPart) return false;
    await onPart(accountId);
    await this.forget(mode, accountId);
    return true;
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
        // Un grupo dejaría seguir escribiendo a quien ya no puede (PRI2-08): en estos modos no hay.
        if (await this.deps.store.getGroup(peerId)) {
          await this.decline(peerId, mode);
          continue;
        }
        if ((await allows(peerId).catch(() => true)) === false) await this.forget(mode, peerId);
      }
    }
  }

  /**
   * Lo que se adjunta a una denuncia (MSG-40): los últimos textos de alguien en un chat o, si se
   * denuncia un mensaje, ese y los más cercanos.
   */
  async reportEvidence(
    {
      peerId,
      mode,
      senderId,
      id,
    }: Pick<StoredMessage, 'peerId' | 'mode' | 'senderId'> & {
      id?: string;
    },
    limit: number,
  ) {
    const texts = (await this.deps.store.listMessages(mode, peerId))
      .filter((m) => m.senderId === senderId)
      .map((m) => ({
        id: m.id,
        sentAt: m.sentAt,
        text: whole(textOf(m).slice(0, MAX_REPORT_TEXT)),
      }))
      .filter(({ text }) => text);
    const reported = texts.findIndex((m) => m.id === id);
    const last = texts.length - limit;
    const from = reported < 0 ? last : Math.min(reported - Math.floor(limit / 2), last);
    return texts
      .slice(Math.max(from, 0))
      .slice(0, limit)
      .map(({ sentAt, text }) => ({ sentAt, text }));
  }

  /** Crea un grupo en el que somos administradores (MSG-02). Devuelve su id. */
  async createGroup(mode: ModeKey, name: string, members: string[]): Promise<string> {
    if (this.rules(mode).allows) throw new Error('En este modo no hay grupos');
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
    const { sent } = await this.changeLocally(null, group, mode);
    void this.flushPending();
    await sent;
    return id;
  }

  /** Cambia el grupo (nombre, miembros, administradores, permisos) si los permisos lo dejan. */
  async updateGroup(groupId: string, change: (g: GroupState) => GroupState): Promise<void> {
    // Solo la parte local espera su turno: el envío puede tardar.
    const local = this.groupChanges.then(async () => {
      const current = await this.deps.store.getGroup(groupId);
      if (!current) throw new Error('Grupo desconocido');
      const state = stateOf(current);
      const next = { ...change(state), revision: Math.min(state.revision + 1, MAX_GROUP_REVISION) };
      return this.changeLocally(current, next, current.mode);
    });
    this.groupChanges = local.catch(() => undefined);
    const { sent } = await local;
    void this.flushPending();
    await sent;
  }

  /**
   * Antes de borrar la cuenta: donde solo mandaba esta persona pasa a mandar también otra. Nadie más
   * se entera de que alguien se ha ido, y el grupo se quedaba sin quien lo llevase (R3B-11).
   */
  async handOverGroups(): Promise<void> {
    for (const group of await this.deps.store.listGroups()) {
      const others = memberIds(group).filter((id) => id !== this.accountId);
      if (group.left || !others.length || !isAdmin(group, this.accountId)) continue;
      if (others.some((id) => isAdmin(group, id))) continue;
      const [heir] = others.sort();
      await this.updateGroup(group.id, (g) => ({
        ...g,
        members: g.members.map((m) => (m.accountId === heir ? { ...m, role: 'admin' } : m)),
      }));
    }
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
    return nameOf(await this.profile(id));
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
    options: { caption?: string; viewOnce?: boolean; replyTo?: string } = {},
  ): Promise<void> {
    const { uri, ...meta } = file;
    // Lo que el contrato no admite se dice ahora, no después de subir un vídeo entero (ADJ2-17).
    AttachmentPointerSchema.omit({ id: true, key: true, size: true }).parse(meta);
    // El sistema vacía la caché de la cámara y la grabadora: se guarda una copia hasta que salga.
    const kept = { ...file, uri: await this.deps.files.keep(uri) };
    // Aún no tiene id ni clave: los pone la subida, justo antes de enviarlo.
    const attachment: AttachmentPointer = { ...meta, ...NOT_UPLOADED };
    const body = {
      kind: 'attachment' as const,
      attachment,
      ...(options.caption ? { caption: options.caption } : {}),
      ...(options.viewOnce ? { viewOnce: true } : {}),
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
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
   * subir, salvo que el servidor esté a punto de borrarlos; las menciones solo valen en su grupo.
   */
  async forward(m: StoredMessage, toPeerId: string): Promise<void> {
    const { body } = m;
    if (body.kind === 'deleted' || body.kind === 'system' || isViewOnce(m)) return;
    const forwarded = Math.min((m.forwarded ?? 0) + 1, MAX_FORWARD_SCORE);
    const content = body.kind === 'text' ? { kind: 'text' as const, text: body.text } : body;
    const old = Date.parse(m.sentAt) < this.now().getTime() - REUPLOAD_AFTER_MS;
    if (content.kind !== 'attachment' || !old) {
      return this.send(toPeerId, m.mode, { ...content, forwarded } as ChatBody);
    }
    const uri = this.deps.files.opened(content.attachment);
    if (!uri) throw new FileExpiredError();
    const { id: _id, key: _key, size: _size, ...meta } = content.attachment;
    const attachment: AttachmentPointer = { ...meta, ...NOT_UPLOADED };
    const kept = { ...meta, uri: await this.deps.files.keep(uri) };
    await this.send(toPeerId, m.mode, { ...content, attachment, forwarded }, kept);
  }

  /** Abre una foto o vídeo de una sola vez: se baja y se descifra (MSG-05). */
  async openViewOnce(m: StoredMessage): Promise<string> {
    if (m.mine || m.body.kind !== 'attachment' || !m.body.viewOnce)
      throw new Error('No disponible');
    return this.deps.files.download(m.body.attachment, { once: true });
  }

  /** Ya se está viendo: queda como «Abierta» desde ahora, aunque se cierre la app (PRI2-10). */
  async markSeenOnce(m: StoredMessage): Promise<void> {
    if (m.body.kind !== 'attachment' || !m.body.viewOnce) return;
    await this.showOpened(m);
    this.tellOwn({ action: 'opened', peerId: m.peerId, targetIds: [m.id] }, m.mode);
  }

  private showOpened = ({ id }: StoredMessage) =>
    this.updateMessage(id, (m) =>
      m.body.kind === 'attachment' && m.body.viewOnce
        ? { ...m, body: { kind: 'opened', type: m.body.attachment.type } }
        : null,
    );

  /** Al salir se borra el archivo. `m` es el mensaje tal como estaba antes de abrirlo. */
  async closeViewOnce(m: StoredMessage): Promise<void> {
    if (m.body.kind === 'attachment') await this.deps.files.remove(m.body.attachment);
  }

  canEdit = (m: StoredMessage) =>
    m.mine &&
    m.body.kind === 'text' &&
    this.now().getTime() - Date.parse(m.sentAt) <= EDIT_WINDOW_MS;

  /**
   * Bandeja: sin solicitudes y sin los chats ocultos, salvo tras escribir el código. En un modo con
   * política, todo lo que queda ya está permitido.
   */
  async conversations(mode: ModeKey): Promise<ChatRow[]> {
    return (await this.inbox(mode)).accepted;
  }

  /** Los últimos mensajes de un chat; el resto se pide ampliando `limit`. */
  async thread(mode: ModeKey, peerId: string, limit = THREAD_PAGE): Promise<StoredMessage[]> {
    const messages = await this.deps.store.recentMessages(mode, peerId, limit);
    // Quien no dice cuándo lee tampoco ve cuándo leen los demás (PRI2-14).
    if ((await this.preferences()).readReceipts) return messages;
    return messages.map((m) => {
      if (!m.readAt) return m;
      const copy = this.unreadCopies.get(m) ?? { ...m, readAt: undefined };
      this.unreadCopies.set(m, copy);
      return copy;
    });
  }

  message = (id: string) => this.deps.store.getMessage(id);

  /**
   * Marca el chat como leído. Si los dos tienen activadas las confirmaciones y el chat no es una
   * solicitud, se lo dice al contacto (MSG-34). En los grupos no se confirma la lectura.
   */
  async markRead(mode: ModeKey, peerId: string): Promise<void> {
    // En la misma cola que los demás cambios: una reacción a la vez lo dejaba sin leer (EST2-11).
    const marked = await this.change(() => this.deps.store.markRead(mode, peerId));
    if (!marked.length) return;
    this.notify();
    const unread = marked.filter((m) => !m.mine && m.body.kind !== 'system');
    const [chat, prefs, group] = await Promise.all([
      this.chat(peerId, mode),
      this.preferences(),
      this.group(peerId),
    ]);
    const told = !group && chat.accepted && prefs.readReceipts;
    // El contrato admite hasta 500 por aviso: si hay más, van en varios (PERF-09).
    for (let from = 0; from < unread.length; from += READ_BATCH) {
      const targetIds = unread.slice(from, from + READ_BATCH).map((m) => m.id);
      // La confirmación también llega a los otros móviles propios; sin ella, se les dice aparte.
      if (told) await this.send(peerId, mode, { kind: 'read', targetIds });
      else this.tellOwn({ action: 'read', peerId, targetIds }, mode);
    }
  }

  /**
   * ¿Se baja una foto sin tocarla? Solo si es de alguien aceptado y no pesa más de lo normal: el
   * tamaño y el tipo los dice quien envía (SEC2-11).
   */
  async opensAlone(m: StoredMessage): Promise<boolean> {
    if (m.body.kind !== 'attachment') return false;
    const { attachment } = m.body;
    if (m.mine || this.deps.files.opened(attachment)) return true;
    return attachment.size <= AUTO_OPEN_BYTES && (await this.knows(m.peerId, m.mode));
  }

  /** Abre un adjunto: lo baja y lo descifra la primera vez. */
  openAttachment = (pointer: AttachmentPointer) => this.deps.files.download(pointer);

  async saveTranscript(m: StoredMessage, transcript: string): Promise<void> {
    // Pueden haberla borrado para todos mientras se transcribía.
    await this.updateMessage(m.id, (now) =>
      now.body.kind === 'attachment' ? { ...now, transcript } : null,
    );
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

  private async withoutHidden<T extends { peerId: string; mode: ModeKey }>(
    items: T[],
  ): Promise<T[]> {
    if (this.revealed) return items;
    const settings = chatFinder(await this.deps.store.listChats());
    return items.filter((item) => !settings(item.mode, item.peerId)?.hidden);
  }

  /** Lo que se guarda en la copia: ni los temporales ni lo de una sola vez, que nacen para borrarse. */
  async history(): Promise<History> {
    const { store } = this.deps;
    const { secretCode, readReceipts } = await this.preferences();
    return {
      messages: (await store.allMessages()).filter((m) => !m.expiresAt && !isUnopened(m)),
      groups: await store.listGroups(),
      chats: await store.listChats(),
      ...(secretCode ? { secretCode } : {}),
      readReceipts,
    };
  }

  /** Recupera el historial de una copia: lo que ya existe en este móvil no se duplica ni se pisa. */
  async restore({ messages, groups, chats, secretCode, readReceipts }: History): Promise<void> {
    const { store } = this.deps;
    if (secretCode && !(await this.preferences()).secretCode) {
      await this.updatePreferences({ secretCode });
    }
    // Quien las tenía apagadas no vuelve a decir cuándo lee por cambiar de móvil (ADJ2-12).
    if (readReceipts === false) await this.updatePreferences({ readReceipts });
    for (const group of groups) {
      if (!(await store.getGroup(group.id))) await store.saveGroup(group);
    }
    const here = await store.listChats();
    for (const chat of chats) {
      // Una copia antigua no dice el modo: lo suyo vale en todos (R3A-08).
      const same = here.filter(
        (c) => c.peerId === chat.peerId && (!chat.mode || c.mode === chat.mode),
      );
      if (!same.some((c) => c.mode === chat.mode)) await store.saveChat(chat);
      // Quien haya escrito antes de restaurar está como solicitud: si ya se le conocía, deja de serlo.
      for (const c of same) {
        await store.saveChat({
          ...c,
          accepted: c.accepted || chat.accepted,
          hidden: c.hidden || chat.hidden,
          timer: c.timerAt ? c.timer : chat.timer,
        });
      }
    }
    await store.saveMessages(messages);
    // Un borrado o una corrección que llegó antes que la copia espera a su mensaje (R3B-04).
    const targets = new Set((await store.allHeld()).map(({ targetId }) => targetId));
    for (const targetId of targets) await this.releaseHeld(targetId);
    this.notify();
    // La copia puede ser de antes de que alguien entrase o saliese (R3B-01).
    void this.refreshGroups();
  }

  profile = (accountId: string): Promise<PublicProfile> => this.people.get(accountId);

  /** Con la identidad cambiada se comprueba la nueva, que es la que se va a aceptar. */
  safetyNumber = (peerId: string) =>
    this.client.safetyNumber(peerId, this.identityChanges.has(peerId));
  matchesScanned = (peerId: string, scanned: string) =>
    this.client.matchesScanned(peerId, scanned, this.identityChanges.has(peerId));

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
      editUndoneIn: [...this.editUndoneIn],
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
    await this.outbox.retry((item) => item.peerId === peerId || !!item.waiting?.includes(peerId));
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
   * Cambia el grupo en este móvil y deja apuntado lo que hay que mandar a los miembros de antes y de
   * después: así los quitados se enteran. Se apunta antes de hacerlo: si la app se cierra en medio,
   * al abrirla se hace aquí y sale para los demás (R3B-05).
   */
  private async changeLocally(current: GroupRecord | null, next: GroupState, mode: ModeKey) {
    const change = current && changeBetween(current, next);
    const enters = !!change?.set.some((m) => !isMember(current!, m.accountId));
    const content = this.envelope(
      {
        kind: 'group',
        group: next,
        ...(change ? { change } : {}),
        ...(await this.timerOf(next.id)),
      },
      mode,
      next.id,
    );
    if (current && change) {
      content.sentAt = timeAfter(current, change, content.sentAt);
      const signed = { change, by: this.accountId, at: content.sentAt, id: content.id };
      if (current.left || !permits(current, signed)) throw new Error('Sin permiso en el grupo');
      // Quien entra parte de lo mismo que los demás, también de cuándo se hizo cada cosa.
      const { stamps } = withChange(current, signed);
      if (enters && content.kind === 'group') Object.assign(content, { stamps });
    }
    const waiting = [
      ...new Set([...(current ? memberIds(current) : []), ...memberIds(next), this.accountId]),
    ];
    const saved = await this.outbox.save({ peerId: next.id, content, waiting, applied: true });
    await this.apply(this.accountId, next.id, content);
    return saved;
  }

  /** El plazo de los temporales, para quien entra en el grupo (GRP2-09). */
  private async timerOf(groupId: string) {
    const { timer, timerAt } = await this.chat(groupId, 'social');
    return { ...(timer ? { timer } : {}), ...(timerAt ? { timerAt } : {}) };
  }

  /** En un grupo escribe y llama quien es miembro y, si solo escriben los administradores, quien lo es. */
  private mayPost(group: GroupRecord, senderId: string, body: ChatBody | ChatContent) {
    return speaks(body) ? canSend(group, senderId) : !group.left && isMember(group, senderId);
  }

  private async fetchAll() {
    // Si la red se corta a media descarga, lo que ya está en el móvil se enseña igual (OFF2-13).
    const { messages, identityChanges, unreadableFrom } = await this.client
      .fetch()
      .catch(async (error: unknown) => {
        await this.receive(await this.client.pending());
        throw error;
      });
    identityChanges.forEach((id) => this.identityChanges.add(id));
    unreadableFrom.forEach((id) => this.unreadableFrom.add(id));
    if (unreadableFrom.length) await this.saveNotices();
    const added = await this.noteNewDevices();
    await this.receive(messages);
    if (identityChanges.length || unreadableFrom.length || added) this.notify();
    await this.purgeExpired();
    await this.enforcePolicies();
    // Tras darse de alta otra vez, lo que se mandó entretanto no ha llegado (R3B-01).
    if (this.client.takeRenewed()) void this.refreshGroups();
  }

  /** Aplica lo descargado y lo da por recibido uno a uno. */
  private async receive(messages: ReceivedMessage[]) {
    for (const { id, senderId, content, serverTimestamp } of messages) {
      const peerId =
        content.groupId ??
        (senderId === this.accountId ? (content.conversationWith ?? senderId) : senderId);
      try {
        // Un cambio de grupo conserva la hora a la que se hizo: con ella se ordenan todos igual.
        const sentAt = timeOf(content, serverTimestamp);
        const age = Date.parse(serverTimestamp) - Date.parse(content.sentAt);
        const dated = { ...content, sentAt };
        await this.apply(senderId, peerId, dated, age < SAME_TIME_MS);
        // Otro móvil de esta cuenta ha contestado, rechazado o está hablando.
        if (dated.kind === 'call' && senderId === this.accountId)
          this.callListeners.forEach((l) => l({ senderId, peerId, content: dated }));
      } catch (error) {
        // Un contenido que no se entiende se suelta y no frena lo que viene detrás (SEC-01). Un
        // fallo del almacén, en cambio, corta: lo no confirmado sale otra vez en la próxima.
        if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
      }
      // Ya está guardado en el móvil: deja de estar pendiente en el cliente.
      await this.client.settle([id]);
    }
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
    if (this.rules(mode).allows) return false;
    if ((await this.deps.store.getChat(mode, senderId))?.accepted) return true;
    return !(await this.closedTo(mode));
  }

  /** Aplica un contenido, propio o ajeno, al historial local. */
  private async apply(
    senderId: string,
    peerId: string,
    received: ChatContent,
    now = false,
  ): Promise<void> {
    if (received.kind === 'group') return this.applyGroup(senderId, received, now);
    if (received.kind === 'own') {
      return senderId === this.accountId ? this.applyOwn(received) : undefined;
    }
    if (received.kind === 'groupRequest') return this.answerGroupRequest(senderId, received);
    const group = received.groupId ? await this.deps.store.getGroup(received.groupId) : null;
    if (received.groupId && !group) return this.awaitGroup(senderId, peerId, received);
    if (group && !this.mayPost(group, senderId, received)) {
      // Su entrada o su ascenso pueden venir detrás: se guarda por si acaso (GRP2-06).
      if (group.left || received.kind === 'call') return;
      await this.holdFor(peerId, senderId, received);
      // O pasó mientras este móvil no estaba: se pregunta cómo está el grupo.
      if (!isMember(group, senderId)) {
        void this.refreshGroup(group);
        // O es quien escribe quien no se ha enterado de que está fuera.
        await this.answerGroupRequest(senderId, { groupId: group.id }).catch(() => undefined);
      }
      return;
    }
    // El modo de un grupo es el suyo, diga lo que diga el mensaje: así no se cuela en otra bandeja.
    const content = group ? { ...received, mode: group.mode } : received;
    const direct = !group && senderId !== this.accountId;
    const allowed = direct ? await this.allowedIn(content.mode, peerId) : null;
    if (allowed === false) return;
    const chat = direct ? await this.deps.store.getChat(content.mode, peerId) : null;
    // Los avisos de una llamada en curso sí entran: es él quien ha abierto el enlace (R6A-07).
    const inCall = content.kind === 'call' && content.action !== 'invite';
    if (direct && !inCall && !chat?.accepted && (await this.closedTo(content.mode))) {
      // Una solicitud que ya estaba sigue; una borrada, o alguien nuevo, no entra.
      if (!(await this.deps.store.recentMessages(content.mode, peerId, 1)).length) return;
    }
    // Escribir a alguien desde otro móvil también es aceptarle en este (OFF2-15).
    if (!group && !direct && speaks(content)) {
      await this.updateChat(peerId, content.mode, { accepted: true });
    }
    if (allowed === null && direct && !chat && opensChat(content)) {
      await this.updateChat(peerId, content.mode, { accepted: false });
    }
    if (
      'targetId' in content &&
      content.targetId &&
      !(await this.deps.store.getMessage(content.targetId))
    ) {
      return this.holdFor(content.targetId, senderId, content, peerId);
    }
    /**
     * Solo lo último que hizo esa persona con esa cosa. El id lleva cuándo se hizo aunque haya esperado;
     * con el reloj adelantado vale la hora del servidor, o no se podría volver a cambiar (R4A-09).
     */
    const made = Math.min(uuidTime(content.id), Date.parse(content.sentAt));
    const mark = `${new Date(made).toISOString()} ${content.id}`;
    const latest =
      (key: string, change: (m: StoredMessage) => StoredMessage | null) => (m: StoredMessage) => {
        if ((m.marks?.[key] ?? '') >= mark) return null;
        const next = change(m);
        return next && { ...next, marks: { ...m.marks, [key]: mark } };
      };
    switch (content.kind) {
      case 'reaction':
        return this.updateTarget(
          content.targetId,
          peerId,
          latest(`reaction:${senderId}`, (m) => ({
            ...m,
            reactions: setOrDelete(m.reactions, senderId, content.emoji),
          })),
        );
      case 'edit':
        return this.updateTarget(
          content.targetId,
          peerId,
          latest('edit', (m) =>
            m.senderId === senderId &&
            m.body.kind === 'text' &&
            Date.parse(content.sentAt) - Date.parse(m.sentAt) <= EDIT_WINDOW_MS
              ? { ...m, body: { kind: 'text', text: content.text }, editedAt: content.sentAt }
              : null,
          ),
        );
      case 'delete':
        // A quien aún le esperaba por no estar aceptado ya no le tiene que llegar (R6B-01).
        if (senderId === this.accountId) {
          await this.outbox.dropWhere(
            (item) =>
              !!item.applied &&
              item.id !== content.id &&
              (item.id === content.targetId ||
                ('targetId' in item.content && item.content.targetId === content.targetId)),
          );
        }
        return this.updateTarget(content.targetId, peerId, (m) =>
          m.senderId === senderId
            ? { ...m, body: { kind: 'deleted' }, reactions: {}, transcript: undefined }
            : null,
        );
      case 'vote':
        return this.updateTarget(
          content.targetId,
          peerId,
          latest(`vote:${senderId}`, (m) =>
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
          ),
        );
      case 'rsvp':
        return this.updateTarget(
          content.targetId,
          peerId,
          latest(`rsvp:${senderId}`, (m) =>
            m.body.kind === 'event'
              ? { ...m, rsvps: { ...m.rsvps, [senderId]: content.answer } }
              : null,
          ),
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
        // Dos cambios que se cruzan dejan el mismo plazo en todos los móviles: el último (GRP2-14).
        if (((await this.chat(peerId, content.mode)).timerAt ?? '') > content.sentAt) return;
        await this.updateChat(peerId, content.mode, {
          timer: content.seconds,
          timerAt: content.sentAt,
        });
        return this.saveNotice(senderId, peerId, content, {
          kind: 'system',
          event: 'timer',
          actorId: senderId,
          targetIds: [],
          timer: content.seconds,
        });
      case 'read':
        if (senderId === this.accountId) {
          // Leído en otro móvil propio: aquí también (OFF2-15).
          for (const targetId of content.targetIds) {
            await this.updateTarget(targetId, peerId, (m) =>
              m.read ? null : { ...m, read: true },
            );
          }
          return;
        }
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
          ...withoutMember(g, senderId, { at: content.sentAt, id: content.id }),
          left: g.left || senderId === this.accountId,
        }));
        await this.saveNotice(senderId, peerId, content, {
          kind: 'system',
          event: 'left',
          actorId: senderId,
          targetIds: [],
        });
        // Quien ha heredado el mando puede haber hecho algo antes de que llegara esta salida.
        return this.releaseHeld(peerId);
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

  private holdFor(targetId: string, senderId: string, content: ChatContent, peerId = targetId) {
    this.heldAgain.add(content.id);
    return this.deps.store.hold({ id: content.id, targetId, senderId, peerId, content });
  }

  /**
   * Lo que llegó antes que este mensaje, este grupo o este cambio ya puede tener dónde aplicarse
   * (ROB-08). Se borra al aplicarlo; si todavía no encaja, sigue esperando. Uno puede dar paso a
   * otro, así que se repasa hasta que ninguno encaja.
   */
  private async releaseHeld(targetId: string) {
    if (this.releasing.has(targetId)) return;
    this.releasing.add(targetId);
    try {
      for (let applied = true; applied;) {
        applied = false;
        for (const { id, senderId, peerId, content } of await this.deps.store.listHeld(targetId)) {
          this.heldAgain.delete(id);
          await this.apply(senderId, peerId, content);
          if (this.heldAgain.delete(id)) continue;
          await this.deps.store.dropHeld(id);
          applied = true;
        }
      }
    } finally {
      this.releasing.delete(targetId);
    }
  }

  /**
   * Un mensaje de un grupo que este móvil no conoce (recién estrenado, o el mensaje ha adelantado a
   * la creación): se guarda y se pide el grupo a quien lo ha mandado (ROB-07). Solo a alguien
   * conocido: contestar solo a una desconocida le diría que has abierto la app (PRI2-01).
   */
  private async awaitGroup(senderId: string, groupId: string, content: ChatContent) {
    await this.holdFor(groupId, senderId, content);
    const known = senderId !== this.accountId && (await this.knows(senderId, content.mode));
    // Otro móvil propio también sabe cómo es, y preguntárselo no le dice nada a nadie (R3B-03).
    if (known || this.client.hasSiblings) {
      await this.askGroup(groupId, content.mode, known ? [senderId] : []);
    }
  }

  /** Pide cómo está un grupo a esas personas y a los otros móviles de la cuenta. */
  private async askGroup(groupId: string, mode: ModeKey, ids: string[]) {
    const now = this.now().getTime();
    const last = this.requestedGroups.get(groupId);
    const who = new Set([...ids, this.accountId]);
    if (last && now - last.at < ANSWER_AGAIN_MS && [...who].every((id) => last.who.has(id))) return;
    this.requestedGroups.set(groupId, { who, at: now });
    // Lo que se contó a otra pregunta no suma con lo que se cuente a esta.
    for (const key of this.claims.keys()) if (key.startsWith(groupId)) this.claims.delete(key);
    const request = this.envelope({ kind: 'groupRequest' }, mode, groupId);
    const { failed, untrusted } = await this.client.sendToMany(ids, request);
    // No ha salido: el próximo mensaje del grupo lo vuelve a intentar (GRP2-12).
    if (failed.length || untrusted.length) this.requestedGroups.delete(groupId);
  }

  /** Este móvil ha estado fuera: pregunta cómo está el grupo a quien lo lleva (R3B-01). */
  private async refreshGroup(group: GroupRecord): Promise<void> {
    if (group.left || !(await this.chat(group.id, group.mode)).accepted) return;
    const others = memberIds(group).filter((id) => id !== this.accountId);
    const admins = others.filter((id) => isAdmin(group, id));
    const asked = (admins.length ? admins : others).slice(0, ASKED_MEMBERS);
    await this.askGroup(group.id, group.mode, asked).catch(() => undefined);
  }

  private async refreshGroups(): Promise<void> {
    const groups = await this.deps.store.listGroups().catch(() => []);
    for (const group of groups) await this.refreshGroup(group);
  }

  /** Solo se le dice cómo es el grupo a quien ya consta como miembro, y no a cada petición. */
  private async answerGroupRequest(
    senderId: string,
    { groupId }: Pick<Content<'groupRequest'>, 'groupId'>,
  ) {
    const group = await this.deps.store.getGroup(groupId);
    if (!group || group.left) return;
    // De un grupo sin aceptar no sale nada: diría que se ha abierto la app (R4A-06).
    if (!(await this.chat(groupId, group.mode)).accepted) return;
    const state = stateOf(group);
    const inside = isMember(group, senderId);
    // A quien ya no está no se le cuenta el grupo: solo que está fuera, si lo dice quien puede.
    const expelled = !inside && !!group.stamps?.[senderId] && isAdmin(group, this.accountId);
    if (!inside && !expelled) return;
    const key = `${groupId}:${senderId}`;
    const now = this.now().getTime();
    if (now - (this.answeredRequests.get(key) ?? 0) < ANSWER_AGAIN_MS) return;
    this.answeredRequests.set(key, now);
    const body = inside
      ? { group: state, stamps: group.stamps, ...(await this.timerOf(groupId)) }
      : {
          group: {
            ...state,
            // Ni cómo se llama ahora ni sus permisos: ya no es cosa suya (R4A-08).
            name: 'LUMEN',
            settings: DEFAULT_GROUP_SETTINGS,
            members: state.members.filter((m) => m.accountId === this.accountId),
            labels: {},
          },
          change: { set: [], out: [senderId] },
        };
    const content = this.envelope({ kind: 'group', ...body }, group.mode, groupId);
    // Con la hora de cuando se le quitó: si otra persona le ha vuelto a añadir después, vale eso.
    if (expelled) content.sentAt = group.stamps![senderId]!.at;
    const { failed } = await this.client.sendToMany([senderId], content);
    if (failed.length) this.answeredRequests.delete(key);
  }

  /** Crear o cambiar un grupo: cada miembro comprueba que quien lo cambia tiene permiso. */
  private async applyGroup(senderId: string, content: Content<'group'>, now: boolean) {
    if (content.groupId !== content.group.id) return;
    const known = await this.deps.store.getGroup(content.groupId);
    if (!known || known.left) return this.enterGroup(senderId, content, known);
    if (!content.change) return this.catchUp(senderId, content, known);
    const { change, sentAt: at, id } = content;
    const signed = { change, by: senderId, at, id, now };
    if (!permits(known, signed)) return this.holdFor(known.id, senderId, content);
    let next = known;
    await this.updateGroupRecord(known.id, (g) => {
      const changed = withChange(g, signed);
      next = { ...changed, left: !isMember(changed, this.accountId) };
      return next;
    });
    await this.tellChanges(senderId, content, systemEvents(known, next, senderId, this.accountId));
    await this.tellNewcomers(senderId, content, known, next);
    await this.releaseHeld(known.id);
  }

  /**
   * Alguien ha añadido a otra persona sin saber aún lo que este móvil había cambiado: a quien entra
   * no se lo dirá nadie más (R3B-02).
   */
  private async tellNewcomers(
    senderId: string,
    { change, stamps, timerAt = '' }: Content<'group'>,
    before: GroupRecord,
    after: GroupRecord,
  ) {
    if (senderId === this.accountId || !stamps) return;
    const waiting = change!.set
      .map((m) => m.accountId)
      .filter((id) => !isMember(before, id) && isMember(after, id));
    if (!waiting.length) return;
    const tell = (body: ChatBody, sentAt: string) => {
      const content = { ...this.envelope(body, after.mode, after.id), sentAt };
      void this.outbox
        .add({ peerId: after.id, content, waiting, applied: true })
        .catch(() => undefined);
    };
    const chat = await this.chat(after.id, after.mode);
    if (isAdmin(after, this.accountId) && (chat.timerAt ?? '') > timerAt) {
      tell({ kind: 'timer', seconds: chat.timer }, chat.timerAt!);
    }
    const theirs = new Set(Object.values(stamps).map(({ id }) => id));
    for (const mine of changesIn(after, after.stamps)) {
      if (mine.by !== this.accountId || theirs.has(mine.id)) continue;
      tell({ kind: 'group', group: stateOf(after), change: mine.change }, mine.at);
    }
  }

  /**
   * El estado entero de un grupo que ya se conocía: se suma lo que falte. Solo vale de quien manda, de
   * otro móvil propio o, si no manda nadie más, de a quien se ha preguntado hace poco, y entonces solo
   * lo que podría hacer por sí mismo o lo que cuentan dos personas (R3B-01, R4A-03).
   */
  private async catchUp(
    senderId: string,
    { group, stamps, sentAt, mode, timer, timerAt }: Content<'group'>,
    known: GroupRecord,
  ) {
    const led = memberIds(known).some((id) => id !== this.accountId && isAdmin(known, id));
    const request = this.requestedGroups.get(known.id);
    const recent = !!request && this.now().getTime() - request.at < ANSWER_AGAIN_MS;
    const leads = senderId === this.accountId || isAdmin(known, senderId);
    if (!stamps || !(leads || (!led && recent && request.who.has(senderId)))) return;
    const limit = Date.parse(sentAt) + CLOCK_TOLERANCE_MS;
    for (const signed of changesIn(group, stamps)) {
      // Una hora inventada por delante de la del servidor ganaría para siempre.
      if (Date.parse(signed.at) > limit) continue;
      if (!leads && !this.credible(known, senderId, signed)) continue;
      let before = known;
      let after = known;
      await this.updateGroupRecord(known.id, (g) => {
        before = g;
        const changed = withChange(g, signed);
        after = { ...changed, left: !isMember(changed, this.accountId) };
        return after;
      });
      // Lo dice quien lo cuenta: no se pone en boca de otra persona lo que no ha dicho (R4A-07).
      const teller = senderId === this.accountId ? signed.by : senderId;
      const events = systemEvents(before, after, teller, this.accountId);
      await this.tellChanges(teller, { groupId: known.id, sentAt: signed.at, mode }, events);
    }
    const { timerAt: mine = '' } = await this.chat(known.id, known.mode);
    if (timerAt && timerAt > mine && Date.parse(timerAt) <= limit) {
      await this.updateChat(known.id, known.mode, { timer: timer ?? null, timerAt });
    }
    await this.releaseHeld(known.id);
  }

  /** ¿Se cree a un miembro que no manda? Una salida, lo que él mismo podría hacer o lo que dicen dos. */
  private credible(group: GroupRecord, senderId: string, signed: SignedChange): boolean {
    const { change, by, at, id } = signed;
    const leaves = change.out.length === 1 && change.out[0] === by && by !== this.accountId;
    if (leaves && !change.set.length && !change.settings && change.name === undefined) return true;
    if (permits(group, { ...signed, by: senderId, now: false })) return true;
    const key = `${group.id}:${id}:${at}:${JSON.stringify(change)}`;
    const tellers = this.claims.get(key) ?? new Set<string>();
    this.claims.set(key, tellers.add(senderId));
    return tellers.size > 1;
  }

  /** Un grupo nuevo en este móvil, o uno del que ya no se era miembro. */
  private async enterGroup(
    senderId: string,
    { group, change, timer, timerAt, stamps, ...content }: Content<'group'>,
    known: GroupRecord | null,
  ) {
    // De un grupo del que se ha salido solo se vuelve si alguien te añade a propósito (GRP2-02).
    if (known && !change?.set.some((m) => m.accountId === this.accountId)) return;
    const answer = !!this.requestedGroups.get(group.id)?.who.has(senderId);
    if (!allowedCreation(group, senderId, this.accountId, answer)) return;
    if (!(await this.mayInvite(senderId, content.mode))) return;
    const mine = senderId === this.accountId;
    // Que te meta en un grupo alguien a quien no conoces también es una solicitud (SEC-03).
    const accepted = mine || (await this.knows(senderId, content.mode));
    const limit = Date.parse(content.sentAt) + CLOCK_TOLERANCE_MS;
    const past = (at: string) => Date.parse(at) <= limit;
    if (!accepted || timer || timerAt) {
      const mode = known?.mode ?? content.mode;
      await this.updateChat(group.id, mode, {
        ...(accepted ? {} : { accepted }),
        timer: timer ?? null,
        ...(timerAt && past(timerAt) ? { timerAt } : {}),
      });
    }
    // Una hora inventada por delante de la del servidor ganaría a todo lo que venga después.
    const trusted = Object.fromEntries(Object.entries(stamps ?? {}).filter(([, s]) => past(s.at)));
    await this.deps.store.saveGroup(joined(group, senderId, known?.mode ?? content.mode, trusted));
    this.requestedGroups.delete(group.id);
    if (!answer) {
      await this.tellChanges(
        senderId,
        content,
        systemEvents(null, group, senderId, this.accountId),
      );
    }
    this.notify();
    await this.releaseHeld(group.id);
  }

  private async tellChanges(
    senderId: string,
    { groupId, sentAt, mode }: Pick<Content<'group'>, 'groupId' | 'sentAt' | 'mode'>,
    events: MessageBody[],
  ) {
    for (const body of events) {
      await this.saveNotice(senderId, groupId, { id: uuidv7(), sentAt, mode }, body);
    }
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
      if (next.body.kind === 'deleted') {
        await this.removeFile(before);
        await this.dropReminders([before]);
      }
      return true;
    });
    if (changed) this.notify();
  }

  private async updateChat(
    peerId: string,
    mode: ModeKey,
    change: Partial<Omit<ChatSettings, 'peerId' | 'mode'>>,
  ) {
    const changed = await this.change(async () => {
      const chat = await this.deps.store.getChat(mode, peerId);
      const next = { ...(chat ?? defaultChatSettings(peerId)), mode, ...change };
      if (chat && JSON.stringify(chat) === JSON.stringify(next)) return false;
      await this.deps.store.saveChat(next);
      return true;
    });
    if (changed) this.notify();
  }

  private async deleteWithFiles(messages: StoredMessage[]) {
    await this.deps.store.deleteMessages(messages.map((m) => m.id));
    await Promise.all(messages.map((m) => this.removeFile(m)));
    await this.dropReminders(messages);
  }

  /** Un evento que ya no está no avisa (PRI-24). */
  private async dropReminders(messages: StoredMessage[]) {
    for (const { id, body } of messages)
      if (body.kind === 'event') await this.deps.dropReminders?.(id).catch(() => undefined);
  }

  /**
   * Borra la copia local descifrada del adjunto de un mensaje que ya no está. Un reenvío y su
   * original comparten archivo: solo se va con el último de los dos (SEC2-10).
   */
  private async removeFile({ body }: StoredMessage) {
    if (body.kind !== 'attachment') return;
    if (await this.deps.store.usesAttachment(body.attachment.id)) return;
    await this.deps.files.remove(body.attachment);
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

/** Dicen a quien ha escrito que se ha abierto su chat. */
const ANSWERS: ReadonlySet<string> = new Set(['vote', 'rsvp', 'reaction', 'read', 'timer']);

/** Lo que se guarda algo que llegó antes que el mensaje o el grupo al que se refiere. */
const HELD_MS = 30 * 24 * 3600_000;

/** Quita el medio emoji que deja un corte. */
const whole = (text: string) => text.replace(/\p{Surrogate}/gu, '');

/** Lo que dice un mensaje con palabras: su texto o el pie de una foto. */
const textOf = ({ body }: StoredMessage) =>
  (body.kind === 'text' ? body.text : body.kind === 'attachment' ? (body.caption ?? '') : '')
    // El servidor no guarda ni el carácter nulo ni medio emoji (SRV2-02).
    .replace(/\0/g, '');

const isUnopened = (m: StoredMessage) => m.body.kind === 'attachment' && isViewOnce(m);

const validChoices = (choices: number[], options: number, multiple: boolean) =>
  new Set(choices).size === choices.length &&
  choices.every((c) => c < options) &&
  (multiple || choices.length <= 1);

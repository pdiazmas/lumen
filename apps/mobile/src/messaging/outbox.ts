import type { AttachmentFiles } from './attachmentFormat';
import { isUntrusted, isTransient, NotSentError } from './sendFailure';
import { isMessage, OUTBOX_MAX, type MessagingStore, type Outgoing } from './store';

/** Lo que la bandeja pide a la mensajería: ella solo sabe de orden, esperas y reintentos. */
export interface OutboxWork {
  store: Pick<MessagingStore, 'listOutgoing' | 'saveOutgoing' | 'deleteOutgoing'>;
  files: Pick<AttachmentFiles, 'release'>;
  /** Cifra y sube el archivo, y completa el contenido con sus datos. */
  upload: (item: Outgoing) => Promise<void>;
  /** Lo cifra, lo manda y lo aplica en este móvil. */
  deliver: (item: Outgoing) => Promise<void>;
  /** Lo aplica en este móvil sin haber salido todavía. */
  applyNow: (item: Outgoing) => Promise<void>;
  changed: () => void;
}

/** Ya salió para los demás del grupo; falta alguien cuya identidad hay que aceptar. */
const isHeldForUntrusted = (item: Outgoing) => !!item.failed && !!item.applied;

/**
 * Cada chat tiene su fila, y sus archivos por subir otra: un vídeo grande no retiene los textos que
 * se escriben detrás, ni un contacto que falla a los demás (EST2-01, REG2-01).
 */
const laneOf = (item: Outgoing) => (item.file ? `${item.peerId}/archivos` : item.peerId);

/**
 * Bandeja de salida: todo se guarda antes de enviarse y se borra cuando ha salido. Lo que falla por
 * la conexión se repite solo; un mensaje que el servidor rechaza se queda en su chat como «No
 * enviado» hasta que se decide.
 */
export class Outbox {
  private items: Outgoing[] = [];
  /** Quien está esperando a que salga lo suyo: se entera si se rechaza. */
  private readonly waiters = new Map<
    string,
    { resolve: () => void; reject: (error: unknown) => void }
  >();
  private readonly lanes = new Map<string, Promise<void>>();

  constructor(private readonly work: OutboxWork) {}

  async load(): Promise<void> {
    this.items = await this.work.store.listOutgoing();
  }

  /** Los mensajes que esperan a salir, en el orden en que se escribieron. */
  waiting = (): Outgoing[] => this.items.filter((item) => isMessage(item.content) && !item.applied);

  /** Se está intentando ahora mismo, con quien lo ha escrito delante. */
  isLeaving = (id: string): boolean => this.waiters.has(id);

  has = (item: Outgoing): boolean => this.items.includes(item);

  /** Lo que irá detrás de este en el mismo chat. */
  after = (item: Outgoing): Outgoing[] =>
    this.items.filter((other) => other.peerId === item.peerId && other.seq > item.seq);

  /** Los archivos que todavía hacen falta para enviar. */
  fileUris = (): string[] => this.items.flatMap(({ file }) => (file ? [file.uri] : []));

  /** Los cambios de grupo hechos aquí que aún no han salido. */
  groupChanges = (): Outgoing[] => this.items.filter(({ content }) => content.kind === 'group');

  /** Guarda el contenido y espera a que salga o a que se quede pendiente. */
  async add(entry: Omit<Outgoing, 'id' | 'seq'>): Promise<void> {
    const { sent } = await this.save(entry);
    void this.flush();
    return sent;
  }

  /** Lo guarda sin mandarlo todavía. `sent` acaba cuando sale o se queda pendiente. */
  async save(entry: Omit<Outgoing, 'id' | 'seq'>): Promise<{ sent: Promise<void> }> {
    if (this.items.filter((item) => !isHeldForUntrusted(item)).length >= OUTBOX_MAX) {
      throw new Error('Demasiados mensajes sin enviar');
    }
    const item: Outgoing = {
      ...entry,
      id: entry.content.id,
      seq: (this.items.at(-1)?.seq ?? 0) + 1,
    };
    const sent = new Promise<void>((resolve, reject) =>
      this.waiters.set(item.id, { resolve, reject }),
    );
    // Quien no la espera no deja un error sin atender.
    sent.catch(() => undefined);
    this.items.push(item);
    try {
      await this.work.store.saveOutgoing(item);
    } catch (error) {
      this.items = this.items.filter((other) => other !== item);
      this.waiters.delete(item.id);
      throw error;
    }
    this.work.changed();
    return { sent };
  }

  /** Manda lo pendiente. Cada fila va por su cuenta y en orden; una sola a la vez por fila. */
  async flush(): Promise<void> {
    for (const lane of new Set(this.items.filter((i) => !i.failed).map(laneOf))) this.start(lane);
    // Lo que se acaba de subir pasa a la fila de su chat: se espera también a esa.
    while (this.lanes.size) await Promise.all(this.lanes.values());
  }

  private next = (lane: string) => this.items.find((item) => !item.failed && laneOf(item) === lane);

  private start(lane: string): void {
    if (!this.lanes.has(lane) && this.next(lane)) this.lanes.set(lane, this.drain(lane));
  }

  private async drain(lane: string): Promise<void> {
    try {
      // Se mira la lista en cada vuelta: lo que se descarta o se escribe entretanto cuenta.
      for (let item = this.next(lane); item; item = this.next(lane)) {
        try {
          await this.leave(item);
        } catch (error) {
          if (isTransient(error)) return await this.postpone(lane, item);
          await this.refuse(item, error);
        }
      }
    } catch (error) {
      // El almacén no ha podido guardar: nadie se queda esperando para siempre.
      this.inLane(lane).forEach((item) => this.settle(item.id, error));
    } finally {
      this.lanes.delete(lane);
    }
  }

  private async leave(item: Outgoing): Promise<void> {
    if (item.file) {
      await this.work.upload(item);
      return this.start(laneOf(item));
    }
    await this.work.deliver(item);
    await this.drop(item);
  }

  private inLane = (lane: string) => this.items.filter((item) => laneOf(item) === lane);

  /** No va a salir insistiendo: o falta aceptar una identidad, o se queda como «No enviado». */
  private async refuse(item: Outgoing, error: unknown): Promise<void> {
    if (!this.has(item)) return this.settle(item.id);
    if (item.applied && isUntrusted(error)) {
      await this.keepForUntrusted(item);
      return this.settle(item.id);
    }
    if (isMessage(item.content) && !item.applied) {
      item.failed = true;
      await this.work.store.saveOutgoing(item);
      this.work.changed();
      return this.settle(item.id, new NotSentError(error));
    }
    this.settle(item.id, error);
    await this.drop(item);
  }

  /**
   * En un grupo ya lo tienen los demás y falta quien ha cambiado de identidad: sale al aceptarla. Se
   * guardan los últimos, para que un miembro sin aceptar no llene la bandeja.
   */
  private async keepForUntrusted(item: Outgoing): Promise<void> {
    item.failed = true;
    await this.work.store.saveOutgoing(item);
    const kept = this.items.filter(isHeldForUntrusted);
    for (const old of kept.slice(0, -OUTBOX_MAX)) await this.drop(old);
  }

  /**
   * No hay conexión: se queda todo como está hasta la próxima vez. Lo que no es un mensaje (una
   * reacción, borrar para todos) ya se ve hecho en este móvil. Solo se guarda lo que ha cambiado: con
   * muchos esperando, cada intento los escribía todos (R5A-06).
   */
  private async postpone(lane: string, tried: Outgoing): Promise<void> {
    let changed = false;
    for (const item of this.inLane(lane)) {
      const apply = !item.applied && !isMessage(item.content);
      if (apply) await this.work.applyNow(item);
      // Descartado mientras tanto: guardarlo otra vez lo resucitaría (EST2-06).
      if ((apply || item === tried) && this.has(item)) await this.work.store.saveOutgoing(item);
      changed ||= apply || this.waiters.has(item.id);
      this.settle(item.id);
    }
    if (changed) this.work.changed();
  }

  private settle(id: string, error?: unknown): void {
    const waiter = this.waiters.get(id);
    this.waiters.delete(id);
    if (error === undefined) waiter?.resolve();
    else waiter?.reject(error);
  }

  /** Lo quita de la bandeja con su archivo: ha salido o se ha descartado. */
  async drop(item: Outgoing): Promise<void> {
    this.items = this.items.filter((other) => other !== item);
    await this.work.store.deleteOutgoing(item.id);
    if (item.file) await this.work.files.release(item.file.uri);
    this.settle(item.id);
    this.work.changed();
  }

  async dropWhere(which: (item: Outgoing) => boolean): Promise<void> {
    for (const item of this.items.filter(which)) await this.drop(item);
  }

  /** Vuelve a intentar lo que se rechazó. */
  async retry(which: (item: Outgoing) => boolean): Promise<void> {
    for (const item of this.items.filter((i) => i.failed && which(i))) {
      delete item.failed;
      await this.work.store.saveOutgoing(item);
    }
    this.work.changed();
    await this.flush();
  }
}

/**
 * Cliente del protocolo de mensajería, común a la app y a las pruebas. Junta el motor Olm (con el
 * núcleo nativo en el móvil y en WebAssembly en las pruebas), la API y el almacén local cifrado.
 * No importa nada de servidor: se puede empaquetar en la app.
 */
import {
  ChatContentSchema,
  ONE_TIME_KEY_REFILL_THRESHOLD,
  type AccountBundles,
  type AccountDevices,
  type ChatContent,
  type DeviceBundleDto,
  type IncomingEnvelope,
  type RegisterDeviceRequest,
  type UploadKeysRequest,
} from '@lumen/contracts';
import {
  E2eError,
  type E2eAddress,
  type LocalIdentity,
  type OlmEngine,
  type Op,
  type RecordChanges,
} from '@lumen/crypto/engine';
import { fromBase64, toBase64, utf8Decode, utf8Encode } from './bytes';
import { pad, unpad } from './padding';

export * from './bytes';

/** Llamadas al servidor. La app las hace con su cliente HTTP; las pruebas, contra el servidor real. */
export interface MessagingApi {
  register(req: RegisterDeviceRequest): Promise<{ deviceId: number }>;
  uploadKeys(req: UploadKeysRequest): Promise<void>;
  keyCount(): Promise<{ oneTimeKeys: number }>;
  bundles(accountId: string): Promise<AccountBundles>;
  /** Dispositivos e identidades de una cuenta, sin gastar claves de un solo uso. */
  devices(accountId: string): Promise<AccountDevices>;
  send(req: {
    recipientId: string;
    envelopes: {
      deviceId: number;
      identityKey: string;
      type: 'prekey' | 'message';
      body: string;
    }[];
  }): Promise<{ serverTimestamp: string }>;
  /** Con `after`, los sobres que siguen a ese: para pasar de los que se quedan retenidos. */
  inbox(after?: string): Promise<{ envelopes: IncomingEnvelope[]; more: boolean }>;
  ack(ids: string[]): Promise<void>;
}

/** Estado del dispositivo que se guarda cifrado en el móvil. */
export interface DeviceState {
  identity: LocalIdentity;
  deviceId: number;
}

export interface DeviceStore {
  loadState(): Promise<DeviceState | null>;
  saveState(state: DeviceState): Promise<void>;
  loadRecords(): Promise<Record<string, string>>;
  applyChanges(changes: RecordChanges): Promise<void>;
}

export interface ReceivedMessage {
  /** El sobre del que salió: con él se confirma que la app ya lo ha guardado (`settle`). */
  id: string;
  senderId: string;
  senderDeviceId: number;
  serverTimestamp: string;
  content: ChatContent;
}

export interface FetchResult {
  messages: ReceivedMessage[];
  /** Contactos cuya identidad ha cambiado: hay que avisar antes de aceptarla. */
  identityChanges: string[];
  /** Sobres que no se han podido abrir (dañados o repetidos). Se descartan. */
  undecryptable: number;
  /** De quién eran: la app avisa de que un mensaje suyo no se ha podido leer, para pedirlo otra vez. */
  unreadableFrom: string[];
}

/** vodozemac guarda como mucho 100 claves privadas de un solo uso: se suben de 50 en 50. */
const ONE_TIME_KEY_BATCH = 50;
const PLACEHOLDER_DEVICE = 1;
/**
 * Mensajes ya descifrados que la app aún no ha confirmado que guardó. Se escriben en el mismo paso
 * que el avance de la sesión: si la app se cierra a medias, salen otra vez en la descarga siguiente
 * en lugar de perderse (un sobre ya abierto no se puede volver a descifrar).
 */
const INBOX = 'inbox:';
/** Claves de un solo uso ya creadas que aún no se han podido publicar. */
const UNPUBLISHED_KEYS = 'upload:one-time-keys';

/** Un fallo de red no dice si el dispositivo sigue dado de alta: null. Cualquier otro error sigue. */
const unknownIfOffline = (error: unknown): null => {
  if ((error as { code?: unknown }).code === 'NETWORK') return null;
  throw error;
};

export class MessagingClient {
  private state: DeviceState | null = null;
  /** Enviar, recibir y aceptar identidades avanzan las mismas sesiones: van de una en una. */
  private readonly newDevices = new Set<string>();
  /** Arrancó sin red: falta comprobar con el servidor que este dispositivo sigue dado de alta. */
  private unconfirmed = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly accountId: string,
    private readonly engine: OlmEngine,
    private readonly api: MessagingApi,
    private readonly store: DeviceStore,
  ) {}

  get deviceId(): number | null {
    return this.state?.deviceId ?? null;
  }

  /**
   * Abre el motor con el estado guardado o da de alta el dispositivo. El servidor ata cada
   * dispositivo a una sesión, así que tras cerrar sesión y volver a entrar hay que darlo de alta otra
   * vez aunque el móvil conserve su estado.
   */
  async start(): Promise<void> {
    const saved = await this.store.loadState();
    // Sin red no se puede preguntar al servidor: con estado guardado se arranca igual, para leer el
    // historial del móvil, y la comprobación queda para la primera operación con red (ROB-23).
    const registered = saved ? await this.isRegistered().catch(unknownIfOffline) : false;
    this.unconfirmed = registered === null;
    this.state = saved && registered !== false ? saved : await this.registerDevice(saved !== null);
    await this.openEngine(this.state);
    // Sin claves nuevas el chat funciona igual con la de reserva: un fallo aquí no impide arrancar
    // (ROB-28) y se reintenta en el próximo arranque.
    if (!this.unconfirmed) await this.refillOneTimeKeys().catch(() => undefined);
  }

  private async openEngine(state: DeviceState): Promise<void> {
    await this.engine.open({
      identity: state.identity,
      address: { name: this.accountId, deviceId: state.deviceId },
      records: await this.engineRecords(),
    });
  }

  /** Lo que el arranque sin red dejó pendiente: comprobar el alta y reponer claves. */
  private async confirmRegistration(): Promise<void> {
    if (!this.unconfirmed) return;
    if (!(await this.isRegistered())) {
      this.state = await this.registerDevice(true);
      await this.openEngine(this.state);
    }
    this.unconfirmed = false;
    await this.refillOneTimeKeys().catch(() => undefined);
  }

  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const confirmed = () => this.confirmRegistration().then(run);
    const next = this.queue.then(confirmed, confirmed);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Lo que es del motor de cifrado: todo menos los mensajes pendientes de guardar. */
  private async engineRecords(): Promise<Record<string, string>> {
    const records = await this.store.loadRecords();
    const own = (key: string) => key.startsWith(INBOX) || key === UNPUBLISHED_KEYS;
    return Object.fromEntries(Object.entries(records).filter(([key]) => !own(key)));
  }

  /** Cifra y envía a todos los dispositivos del destinatario y a nuestros otros dispositivos. */
  send(recipientId: string, content: ChatContent): Promise<string> {
    return this.exclusive(() => this.sendNow(recipientId, content));
  }

  private async sendNow(recipientId: string, content: ChatContent): Promise<string> {
    const { serverTimestamp } = await this.sendTo(recipientId, content);
    if (recipientId !== this.accountId) {
      await this.sendTo(this.accountId, { ...content, conversationWith: recipientId }, true);
    }
    return serverTimestamp;
  }

  /**
   * Envío de grupo: un sobre cifrado por miembro con sus sesiones de siempre (el servidor no sabe
   * que es un grupo) y una copia para nuestros otros dispositivos. Un miembro que falla (sin
   * dispositivos o con identidad nueva sin aceptar) no frena al resto; el error se lanza al final.
   */
  sendToMany(recipientIds: string[], content: ChatContent): Promise<void> {
    return this.exclusive(() => this.sendToManyNow(recipientIds, content));
  }

  private async sendToManyNow(recipientIds: string[], content: ChatContent): Promise<void> {
    const failures: unknown[] = [];
    for (const id of new Set([
      ...recipientIds.filter((r) => r !== this.accountId),
      this.accountId,
    ])) {
      await this.sendTo(id, content, true).catch((error: unknown) => failures.push(error));
    }
    if (failures.length) throw failures[0];
  }

  /**
   * Descarga, descifra y valida todo lo pendiente; confirma la recepción al servidor. Lo descifrado
   * queda apuntado hasta que la app llama a `settle`: primero salen los que quedaron de antes.
   */
  fetch(): Promise<FetchResult> {
    return this.exclusive(() => this.fetchNow());
  }

  /** La app ya ha guardado estos mensajes: dejan de estar pendientes. */
  async settle(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.store.applyChanges(Object.fromEntries(ids.map((id) => [`${INBOX}${id}`, null])));
  }

  private async pending(): Promise<ReceivedMessage[]> {
    const records = await this.store.loadRecords();
    return Object.entries(records)
      .filter(([key]) => key.startsWith(INBOX))
      .map(([, value]) => JSON.parse(value) as ReceivedMessage)
      .sort((a, b) => a.serverTimestamp.localeCompare(b.serverTimestamp));
  }

  private async fetchNow(): Promise<FetchResult> {
    const result: FetchResult = {
      messages: await this.pending(),
      identityChanges: [],
      undecryptable: 0,
      unreadableFrom: [],
    };
    // Lo que llega de un contacto cuya identidad ha cambiado no se confirma: se queda en el
    // servidor y se abre cuando la persona acepta la identidad nueva. Confirmarlo lo perdía.
    // Los retenidos siguen ahí en cada descarga: se pasa de ellos con el cursor para que cien
    // sobres sin aceptar no tapen todo lo que viene detrás (ROB-27).
    let after: string | undefined;
    for (;;) {
      const page = await this.api.inbox(after);
      const opened: string[] = [];
      for (const envelope of page.envelopes) {
        if (await this.open(envelope, result)) opened.push(envelope.id);
      }
      if (opened.length) await this.api.ack(opened);
      after = page.envelopes.at(-1)?.id;
      if (!page.more || !after) return result;
    }
  }

  /** Número de seguridad con un contacto (SEC-17). Null si aún no hay sesión con él. */
  async safetyNumber(accountId: string) {
    const identityKey = await this.remoteIdentityKey(accountId);
    return identityKey ? this.engine.safetyNumber(accountId, identityKey) : null;
  }

  async matchesScanned(accountId: string, scanned: string): Promise<boolean> {
    const identityKey = await this.remoteIdentityKey(accountId);
    return identityKey ? this.engine.matchesScanned(accountId, identityKey, scanned) : false;
  }

  /** Acepta la nueva identidad de un contacto tras avisar al usuario. */
  acceptIdentity(accountId: string): Promise<void> {
    return this.exclusive(() => this.acceptIdentityNow(accountId));
  }

  private async acceptIdentityNow(accountId: string): Promise<void> {
    const bundles = await this.api.bundles(accountId);
    for (const bundle of bundles.devices) {
      const address = { name: accountId, deviceId: bundle.deviceId };
      await this.persist(this.engine.trustIdentity(address, bundle.identityKey));
      await this.persist(this.engine.processBundle(address, bundle));
    }
  }

  private async sendTo(recipientId: string, content: ChatContent, optional = false) {
    const plaintext = toBase64(pad(utf8Encode(JSON.stringify(content))));
    for (let attempt = 0; ; attempt++) {
      const { devices } = await this.api.devices(recipientId);
      if (!devices.length) {
        if (optional) return { serverTimestamp: content.sentAt };
        throw new E2eError('NO_DEVICES', 'El destinatario no tiene dispositivos.');
      }
      const envelopes = [];
      let stale = false;
      // Con una sesión ya abierta también se mira la identidad que publica ahora: si ha cambiado
      // (reinstalación), cifrar con la sesión vieja mandaba mensajes que nadie podía leer. Se mira
      // antes de pedir paquetes: un envío que no va a salir no gasta claves del otro (EST-22b).
      const trusted = await this.trustedAmong(recipientId, devices);
      const bundles = await this.bundlesFor(recipientId, trusted);
      for (const device of trusted) {
        const address = { name: recipientId, deviceId: device.deviceId };
        const bundle = bundles.get(device.deviceId);
        if (!(await this.engine.hasSession(address))) {
          if (!bundle) {
            stale = true;
            continue;
          }
          await this.noteNewDevice(address);
          await this.persist(this.engine.processBundle(address, bundle));
        }
        const envelope = await this.persist(this.engine.encrypt(address, plaintext));
        envelopes.push({
          deviceId: device.deviceId,
          identityKey: device.identityKey,
          ...envelope,
        });
      }
      // Un dispositivo apareció después de pedir los paquetes: se empieza otra vez con la lista nueva.
      if (stale && attempt < 2) continue;
      if (!envelopes.length) return { serverTimestamp: content.sentAt };
      try {
        return await this.api.send({ recipientId, envelopes });
      } catch (error) {
        // La lista de dispositivos ha cambiado mientras cifrábamos: se pide otra vez.
        if ((error as { code?: string }).code !== 'DEVICES_CHANGED' || attempt >= 2) throw error;
      }
    }
  }

  /** Los dispositivos cuya identidad se conoce. Uno ajeno que ha cambiado frena el envío. */
  private async trustedAmong(recipientId: string, devices: AccountDevices['devices']) {
    const trusted = [];
    for (const device of devices) {
      const address = { name: recipientId, deviceId: device.deviceId };
      if (await this.engine.trusts(address, device.identityKey)) trusted.push(device);
      // Un dispositivo nuestro que ha cambiado se queda sin copia; no frena el envío.
      else if (recipientId !== this.accountId)
        throw new E2eError('UNTRUSTED_IDENTITY', 'La identidad del contacto ha cambiado.');
    }
    return trusted;
  }

  /**
   * Paquetes para abrir sesión, solo si falta alguna (EST-22): pedirlos gasta una clave de un solo
   * uso de cada dispositivo, y en una conversación ya abierta no hacen falta.
   */
  private async bundlesFor(recipientId: string, devices: AccountDevices['devices']) {
    const open = await Promise.all(
      devices.map((d) => this.engine.hasSession({ name: recipientId, deviceId: d.deviceId })),
    );
    if (open.every(Boolean)) return new Map<number, DeviceBundleDto>();
    const { devices: fresh } = await this.api.bundles(recipientId);
    return new Map(fresh.map((bundle) => [bundle.deviceId, bundle]));
  }

  /** false si el sobre se queda sin abrir a la espera de que se acepte una identidad nueva. */
  private async open(envelope: IncomingEnvelope, result: FetchResult): Promise<boolean> {
    const from: E2eAddress = { name: envelope.senderId, deviceId: envelope.senderDeviceId };
    try {
      await this.noteNewDevice(from);
      const { result: plaintext, changes, previous } = await this.engine.decrypt(from, envelope);
      const content = this.read(plaintext, envelope.senderId);
      const message: ReceivedMessage | null = content && {
        id: envelope.id,
        senderId: envelope.senderId,
        senderDeviceId: envelope.senderDeviceId,
        serverTimestamp: envelope.serverTimestamp,
        content,
      };
      // El avance de la sesión y el mensaje se guardan a la vez: o están los dos o ninguno.
      const saved = await this.store
        .applyChanges({
          ...changes,
          ...(message ? { [`${INBOX}${envelope.id}`]: JSON.stringify(message) } : {}),
        })
        .then(
          () => true,
          () => false,
        );
      if (!saved) {
        // No se ha podido guardar (EST-81b): la sesión vuelve atrás y el sobre se queda en el
        // servidor para la próxima descarga, en vez de darse por perdido.
        this.engine.restore(previous);
        return false;
      }
      if (message) result.messages.push(message);
      else this.lost(envelope, result);
    } catch (error) {
      if (error instanceof E2eError && error.code === 'UNTRUSTED_IDENTITY') {
        if (!result.identityChanges.includes(envelope.senderId))
          result.identityChanges.push(envelope.senderId);
        return false;
      }
      this.lost(envelope, result);
    }
    return true;
  }

  /**
   * Lo que llega descifrado sigue siendo entrada no fiable: se valida igual que en el servidor. Un
   * mensaje de sincronización solo vale si viene de un dispositivo nuestro.
   */
  private read(plaintext: string, senderId: string): ChatContent | null {
    try {
      const parsed = ChatContentSchema.safeParse(
        JSON.parse(utf8Decode(unpad(fromBase64(plaintext)))),
      );
      if (!parsed.success) return null;
      const synced = parsed.data.conversationWith !== undefined;
      return synced && senderId !== this.accountId ? null : parsed.data;
    } catch {
      return null;
    }
  }

  /**
   * Un contacto que ya conocíamos escribe o recibe desde un dispositivo nuevo (SEG-44): no se
   * bloquea nada, pero queda apuntado para que la app lo diga.
   */
  private async noteNewDevice(remote: E2eAddress): Promise<void> {
    if (remote.name !== this.accountId && (await this.engine.isNewDeviceOf(remote)))
      this.newDevices.add(remote.name);
  }

  /** Contactos con dispositivo nuevo desde la última vez que se preguntó. */
  drainNewDevices(): string[] {
    const peers = [...this.newDevices];
    this.newDevices.clear();
    return peers;
  }

  /** Un sobre que no se abre se descarta (volver a bajarlo no lo arregla), pero queda dicho de quién. */
  private lost(envelope: IncomingEnvelope, result: FetchResult): void {
    result.undecryptable++;
    const foreign = envelope.senderId !== this.accountId;
    if (foreign && !result.unreadableFrom.includes(envelope.senderId))
      result.unreadableFrom.push(envelope.senderId);
  }

  private async isRegistered(): Promise<boolean> {
    try {
      await this.api.keyCount();
      return true;
    } catch (error) {
      if ((error as { code?: unknown }).code === 'NOT_FOUND') return false;
      throw error;
    }
  }

  /** Con una identidad nueva, las sesiones de la anterior ya no sirven: se abren de nuevo al enviar. */
  private async registerDevice(replacing: boolean): Promise<DeviceState> {
    const { result: identity, changes } = await this.engine.createIdentity();
    if (replacing) {
      for (const key of Object.keys(await this.store.loadRecords())) {
        if (key.startsWith('session:')) changes[key] = null;
      }
    }
    await this.store.applyChanges(changes);
    await this.engine.open({
      identity,
      address: { name: this.accountId, deviceId: PLACEHOLDER_DEVICE },
      records: await this.engineRecords(),
    });
    const fallbackKey = await this.persist(this.engine.rotateFallbackKey());
    const oneTimeKeys = await this.persist(this.engine.generateOneTimeKeys(ONE_TIME_KEY_BATCH));
    const { deviceId } = await this.api.register({ ...identity, fallbackKey, oneTimeKeys });
    const state: DeviceState = { identity, deviceId };
    await this.store.saveState(state);
    return state;
  }

  /** Sube más claves de un solo uso cuando quedan pocas, para no depender de la de reserva. */
  private async refillOneTimeKeys() {
    const { oneTimeKeys: left } = await this.api.keyCount();
    const waiting = (await this.store.loadRecords())[UNPUBLISHED_KEYS];
    if (left >= ONE_TIME_KEY_REFILL_THRESHOLD) {
      // Hay de sobra: si quedaba un lote apuntado es que sí llegó y solo se perdió la respuesta.
      // Se olvida, para no volver a publicar más adelante claves ya repartidas (ROB-28b).
      if (waiting) await this.store.applyChanges({ [UNPUBLISHED_KEYS]: null });
      return;
    }
    // Las claves quedan apuntadas antes de subirlas: si la subida falla, la próxima vez se suben
    // esas mismas en vez de crear otras cincuenta (ROB-28).
    const oneTimeKeys = waiting
      ? (JSON.parse(waiting) as UploadKeysRequest['oneTimeKeys'])
      : await this.persist(this.engine.generateOneTimeKeys(ONE_TIME_KEY_BATCH));
    if (!waiting)
      await this.store.applyChanges({ [UNPUBLISHED_KEYS]: JSON.stringify(oneTimeKeys) });
    await this.api.uploadKeys({ oneTimeKeys });
    await this.store.applyChanges({ [UNPUBLISHED_KEYS]: null });
  }

  private async remoteIdentityKey(accountId: string): Promise<string | null> {
    const records = await this.store.loadRecords();
    const prefix = `identity:${accountId}.`;
    const key = Object.keys(records).find((k) => k.startsWith(prefix));
    return key ? (records[key] ?? null) : null;
  }

  private async persist<T>(op: Promise<Op<T>>): Promise<T> {
    const { result, changes, previous } = await op;
    if (!Object.keys(changes).length) return result;
    try {
      await this.store.applyChanges(changes);
    } catch (error) {
      // Si no se ha podido guardar, la memoria vuelve a como estaba: no queda por delante del disco.
      this.engine.restore(previous);
      throw error;
    }
    return result;
  }
}

/** Almacén en memoria para pruebas. */
export class MemoryDeviceStore implements DeviceStore {
  state: DeviceState | null = null;
  records: Record<string, string> = {};
  async loadState() {
    return this.state ? { ...this.state } : null;
  }
  async saveState(state: DeviceState) {
    this.state = { ...state };
  }
  async loadRecords() {
    return { ...this.records };
  }
  async applyChanges(changes: RecordChanges) {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete this.records[key];
      else this.records[key] = value;
    }
  }
}

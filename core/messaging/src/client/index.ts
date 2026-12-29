/**
 * Cliente del protocolo de mensajería, común a la app y a las pruebas. Junta el motor Olm (con el
 * núcleo nativo en el móvil y en WebAssembly en las pruebas), la API y el almacén local cifrado.
 * No importa nada de servidor: se puede empaquetar en la app.
 */
import {
  ChatContentSchema,
  MAX_ENVELOPE_CHARS,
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

/** Lo que hace sonar un móvil: algo nuevo que leer o una llamada, no una lectura ni un cambio. */
const ALERTING: ReadonlySet<ChatContent['kind']> = new Set([
  'text',
  'attachment',
  'contact',
  'poll',
  'event',
]);
const deservesAlert = (content: ChatContent) =>
  ALERTING.has(content.kind) || (content.kind === 'call' && content.action === 'invite');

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
    alert?: true;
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
  serverTimestamp: string;
  content: ChatContent;
}

export interface FetchResult {
  messages: ReceivedMessage[];
  /** Contactos cuya identidad ha cambiado: hay que avisar antes de aceptarla. */
  identityChanges: string[];
  /**
   * De quién eran los sobres que no se han podido abrir (dañados o repetidos). Se descartan, y la app
   * avisa de que un mensaje suyo no se ha podido leer, para pedirlo otra vez.
   */
  unreadableFrom: string[];
}

/** Qué ha pasado con cada miembro en un envío de grupo. */
export interface GroupDelivery {
  /** Ya no se les puede escribir: cuenta cerrada, bloqueo o ningún dispositivo. No es un fallo. */
  unreachable: string[];
  /** Su identidad ha cambiado: hay que aceptarla antes de volver a escribirles. */
  untrusted: string[];
  /** No ha salido por un fallo pasajero: a estos hay que repetírselo, con el mismo id. */
  failed: { accountId: string; error: unknown }[];
  /** Hora del servidor del último envío que sí ha salido. */
  serverTimestamp: string | null;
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
/** Identidades de los otros dispositivos de la cuenta la última vez que se miró. */
const OWN_DEVICES = 'own-devices';
const CLIENT_RECORDS = new Set([UNPUBLISHED_KEYS, OWN_DEVICES]);

/** Errores que solo dicen que a esa cuenta no se le puede escribir. */
const UNREACHABLE = new Set(['NOT_FOUND', 'INVALID_MESSAGE', 'VALIDATION_FAILED']);

/** Un fallo de red no dice si el dispositivo sigue dado de alta: null. Cualquier otro error sigue. */
const unknownIfOffline = (error: unknown): null => {
  const { code, status = 0 } = error as { code?: unknown; status?: number };
  // Un servidor caído o saturado tampoco impide leer lo que ya está en el móvil (OFF2-14).
  if (code === 'NETWORK' || code === 'RATE_LIMITED' || status >= 500) return null;
  throw error;
};

export class MessagingClient {
  private state: DeviceState | null = null;
  private readonly newDevices = new Set<string>();
  /** Arrancó sin red: falta comprobar con el servidor que este dispositivo sigue dado de alta. */
  private unconfirmed = false;
  /** De quién eran los sobres sin abrir, hasta que una descarga entera llega a decirlo. */
  private readonly unreadable = new Set<string>();
  /** Identidad nueva de un contacto que se ha enseñado para comprobarla, antes de aceptarla. */
  private readonly shownIdentity = new Map<string, string>();
  private ownDevices: string | null = null;
  private renewed = false;
  /** Enviar, recibir y aceptar identidades avanzan las mismas sesiones: van de una en una. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly accountId: string,
    private readonly engine: OlmEngine,
    private readonly api: MessagingApi,
    private readonly store: DeviceStore,
  ) {}

  /** ¿Tiene o ha tenido la cuenta otros móviles? Si aún no se sabe, se da por hecho. */
  get hasSiblings(): boolean {
    return this.ownDevices !== '[]';
  }

  /** true una vez si este móvil se ha dado de alta otra vez: lo que esperaba para él se perdió. */
  takeRenewed(): boolean {
    const { renewed } = this;
    this.renewed = false;
    return renewed;
  }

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
    if (!this.unconfirmed) await this.checkUp();
  }

  /** Lo que se mira con el servidor al arrancar. Si falla, el chat funciona igual y se repite otro día. */
  private async checkUp(): Promise<void> {
    await this.refillOneTimeKeys().catch(() => undefined);
    await this.api
      .devices(this.accountId)
      .then(({ devices }) => this.noteOwnDevices(devices))
      .catch(() => undefined);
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
    await this.checkUp();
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
    const own = (key: string) => key.startsWith(INBOX) || CLIENT_RECORDS.has(key);
    return Object.fromEntries(Object.entries(records).filter(([key]) => !own(key)));
  }

  /**
   * Cifra y envía a todos los dispositivos del destinatario y a nuestros otros dispositivos.
   * `wanted` dice, justo antes de mandarlo, si sigue haciendo falta.
   */
  send(recipientId: string, content: ChatContent, wanted?: () => boolean): Promise<string> {
    return this.exclusive(() => this.sendNow(recipientId, content, wanted));
  }

  private async sendNow(
    recipientId: string,
    content: ChatContent,
    wanted?: () => boolean,
  ): Promise<string> {
    const { serverTimestamp } = await this.sendTo(recipientId, content, { wanted });
    if (recipientId !== this.accountId) {
      await this.sendTo(
        this.accountId,
        { ...content, conversationWith: recipientId },
        { optional: true },
      );
    }
    return serverTimestamp;
  }

  /**
   * Envío de grupo: un sobre cifrado por miembro con sus sesiones de siempre (el servidor no sabe
   * que es un grupo) y una copia para nuestros otros dispositivos. Un miembro al que no se llega no
   * frena al resto: se devuelve qué ha pasado con cada uno en vez de dar el envío por fallido.
   */
  sendToMany(
    recipientIds: string[],
    content: ChatContent,
    wanted?: () => boolean,
  ): Promise<GroupDelivery> {
    return this.exclusive(() => this.sendToManyNow(recipientIds, content, wanted));
  }

  private async sendToManyNow(
    ids: string[],
    content: ChatContent,
    wanted?: () => boolean,
  ): Promise<GroupDelivery> {
    const report: GroupDelivery = {
      unreachable: [],
      untrusted: [],
      failed: [],
      serverTimestamp: null,
    };
    const targets = [...new Set([...ids.filter((id) => id !== this.accountId), this.accountId])];
    for (const [i, id] of targets.entries()) {
      try {
        const { serverTimestamp } = await this.sendTo(id, content, { optional: true, wanted });
        // La copia para los demás móviles propios no es una entrega: sin ella contaba como enviado
        // lo que no le había llegado a nadie (OFF2-12).
        if (id !== this.accountId || targets.length === 1) report.serverTimestamp = serverTimestamp;
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code === 'UNTRUSTED_IDENTITY') report.untrusted.push(id);
        // Sobre los demás, NOT_FOUND es una cuenta a la que ya no se llega. Sobre la propia, que
        // este dispositivo ha dejado de estar dado de alta: entonces no ha salido nada.
        // Unas claves rotas en el móvil de un miembro son cosa suya: a los demás sí les llega (SRV2-03).
        else if (UNREACHABLE.has(String(code)) && id !== this.accountId)
          report.unreachable.push(id);
        else report.failed.push({ accountId: id, error });
        if (code === 'NOT_FOUND' && id === this.accountId) {
          report.failed.push(...report.unreachable.map((accountId) => ({ accountId, error })));
          report.unreachable = [];
        }
        // Sin red, o si el servidor pide esperar, seguir solo suma peticiones perdidas.
        if (code === 'NETWORK' || code === 'RATE_LIMITED') {
          report.failed.push(...targets.slice(i + 1).map((accountId) => ({ accountId, error })));
          break;
        }
      }
    }
    return report;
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

  async pending(): Promise<ReceivedMessage[]> {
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
      unreadableFrom: [],
    };
    // Lo que llega de un contacto cuya identidad ha cambiado no se confirma: se queda en el
    // servidor y se abre cuando la persona acepta la identidad nueva. Confirmarlo lo perdía.
    // Los retenidos siguen ahí en cada descarga: se pasa de ellos con el cursor para que cien
    // sobres sin aceptar no tapen todo lo que viene detrás (ROB-27).
    let after: string | undefined;
    let spent = false;
    for (;;) {
      const page = await this.api.inbox(after);
      const opened: string[] = [];
      for (const envelope of page.envelopes) {
        if (await this.open(envelope, result)) opened.push(envelope.id);
        spent ||= envelope.type === 'prekey';
      }
      if (opened.length) await this.api.ack(opened);
      after = page.envelopes.at(-1)?.id;
      if (page.more && after) continue;
      // Cada conversación nueva gasta una clave: se reponen ya, no al abrir la app (SRV-12).
      if (spent) await this.refillOneTimeKeys().catch(() => undefined);
      result.unreadableFrom = [...this.unreadable];
      this.unreadable.clear();
      return result;
    }
  }

  /**
   * Número de seguridad con un contacto (SEC-17). Null si aún no hay sesión con él. Con `changed`,
   * el de la identidad nueva que falta por aceptar: comparar la antigua daba una alarma falsa
   * (SEC2-12).
   */
  async safetyNumber(accountId: string, changed = false) {
    const identityKey = await this.identityToCheck(accountId, changed);
    return identityKey ? this.engine.safetyNumber(accountId, identityKey) : null;
  }

  async matchesScanned(accountId: string, scanned: string, changed = false): Promise<boolean> {
    const identityKey = await this.identityToCheck(accountId, changed);
    return identityKey ? this.engine.matchesScanned(accountId, identityKey, scanned) : false;
  }

  /** Acepta la nueva identidad de un contacto tras avisar al usuario. */
  acceptIdentity(accountId: string): Promise<void> {
    return this.exclusive(() => this.acceptIdentityNow(accountId));
  }

  private async acceptIdentityNow(accountId: string): Promise<void> {
    const bundles = await this.api.bundles(accountId);
    // Se acepta la que se ha enseñado: si el servidor da ya otra, hay que volver a mirarla.
    const seen = this.shownIdentity.get(accountId);
    if (seen && !bundles.devices.some((d) => d.identityKey === seen))
      throw new E2eError('UNTRUSTED_IDENTITY', 'La identidad del contacto ha vuelto a cambiar.');
    for (const bundle of bundles.devices) {
      const address = { name: accountId, deviceId: bundle.deviceId };
      // Si ha cambiado también la de otro móvil suyo, se enseña aparte antes de aceptarla (R10A-01).
      const shown = !seen || bundle.identityKey === seen;
      if (!shown && !(await this.engine.trusts(address, bundle.identityKey))) continue;
      await this.persist(this.engine.trustIdentity(address, bundle.identityKey));
      await this.persist(this.engine.processBundle(address, bundle));
    }
    this.shownIdentity.delete(accountId);
  }

  private async sendTo(
    recipientId: string,
    content: ChatContent,
    { optional = false, wanted = () => true }: { optional?: boolean; wanted?: () => boolean } = {},
  ) {
    const addressed = { ...content, from: this.accountId, to: recipientId };
    const plaintext = toBase64(pad(utf8Encode(JSON.stringify(addressed))));
    for (let attempt = 0; ; attempt++) {
      const { devices } = await this.api.devices(recipientId);
      if (recipientId === this.accountId) await this.noteOwnDevices(devices);
      if (!devices.length) {
        if (optional) return { serverTimestamp: content.sentAt };
        throw new E2eError('NO_DEVICES', 'El destinatario no tiene dispositivos.');
      }
      if (!wanted()) throw new Error('Descartado');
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
        // El servidor lo rechazaría, y sin decirlo parecería enviado (R4A-04).
        if (envelope.body.length > MAX_ENVELOPE_CHARS)
          throw Object.assign(new Error('No cabe en un sobre'), { code: 'PAYLOAD_TOO_LARGE' });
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
        return await this.api.send({
          recipientId,
          envelopes,
          ...(recipientId !== this.accountId && deservesAlert(content) ? { alert: true } : {}),
        });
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
      else if (recipientId !== this.accountId)
        throw new E2eError('UNTRUSTED_IDENTITY', 'La identidad del contacto ha cambiado.');
      else {
        // Uno nuestro que se ha dado de alta otra vez: ya sale el aviso de dispositivo nuevo, y sin
        // esto se quedaría sin copia de lo enviado para siempre.
        await this.persist(this.engine.trustIdentity(address, device.identityKey));
        trusted.push(device);
      }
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
      const trusted = await this.isOwnOrPeer(from, changes).catch(() => null);
      if (trusted === null) {
        // No se ha podido preguntar si es nuestro: se queda en el servidor para la próxima (R3A-05).
        this.engine.restore(previous);
        return false;
      }
      const content = trusted ? this.read(plaintext, envelope.senderId) : null;
      const message: ReceivedMessage | null = content && {
        id: envelope.id,
        senderId: envelope.senderId,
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
      else this.lost(envelope);
    } catch (error) {
      const { code } = error as { code?: unknown };
      if (code === 'UNTRUSTED_IDENTITY') {
        if (!result.identityChanges.includes(envelope.senderId))
          result.identityChanges.push(envelope.senderId);
        return false;
      }
      // Ya se abrió y se guardó; solo se perdió la confirmación. No falta ningún mensaje (ROB-21).
      if (code === 'DUPLICATE_MESSAGE') return true;
      this.lost(envelope);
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
      const { from = senderId, to = this.accountId, ...content } = parsed.data;
      if (from !== senderId || to !== this.accountId) return null;
      const synced = content.conversationWith !== undefined;
      return synced && senderId !== this.accountId ? null : content;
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

  /**
   * Apunta los dispositivos de la cuenta propia y avisa si hay alguno que no estaba (SEC-05): quien
   * entrara en ella recibiría copia de todo lo que se envía. La primera lista es la de partida.
   */
  private async noteOwnDevices(devices: AccountDevices['devices']): Promise<void> {
    this.ownDevices ??= (await this.store.loadRecords())[OWN_DEVICES] ?? null;
    const before = this.ownDevices;
    const known = new Set(before ? (JSON.parse(before) as string[]) : []);
    const added = devices.map((d) => d.identityKey).filter((key) => !known.has(key));
    // Los que ya no están se recuerdan: lo último que escribieron puede estar por llegar (R3A-06).
    const current = JSON.stringify([...known, ...added].sort());
    if (before === current) return;
    await this.store.applyChanges({ [OWN_DEVICES]: current });
    this.ownDevices = current;
    if (before !== null && added.length) this.newDevices.add(this.accountId);
  }

  /**
   * Un sobre «nuestro» de un dispositivo que no consta no se aplica, y se avisa (SEC2-06): sin esto
   * el servidor podría escribir en nuestros chats, o cambiar nuestros grupos, como si fuéramos
   * nosotros.
   */
  private async isOwnOrPeer(from: E2eAddress, changes: RecordChanges): Promise<boolean> {
    if (from.name !== this.accountId) return true;
    const record = `identity:${from.name}.${from.deviceId}`;
    const key = changes[record] ?? (await this.store.loadRecords())[record];
    const listed = () =>
      !!key && !!this.ownDevices && this.ownDevices.includes(JSON.stringify(key));
    if (listed()) return true;
    await this.noteOwnDevices((await this.api.devices(this.accountId)).devices);
    if (listed()) return true;
    this.newDevices.add(this.accountId);
    return false;
  }

  /** Contactos con dispositivo nuevo desde la última vez que se preguntó. */
  drainNewDevices(): string[] {
    const peers = [...this.newDevices];
    this.newDevices.clear();
    return peers;
  }

  /** Un sobre que no se abre se descarta (volver a bajarlo no lo arregla), pero queda dicho de quién. */
  private lost(envelope: IncomingEnvelope): void {
    if (envelope.senderId !== this.accountId) this.unreadable.add(envelope.senderId);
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
      this.renewed = true;
      for (const key of Object.keys(await this.store.loadRecords())) {
        // Los móviles que ya se conocían no se olvidan: uno ajeno pasaría por propio (R4A-05).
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

  private async identityToCheck(accountId: string, changed: boolean): Promise<string | null> {
    if (!changed) return this.remoteIdentityKey(accountId);
    const { devices } = await this.api.devices(accountId);
    for (const { deviceId, identityKey } of devices) {
      if (await this.engine.trusts({ name: accountId, deviceId }, identityKey)) continue;
      this.shownIdentity.set(accountId, identityKey);
      return identityKey;
    }
    return this.remoteIdentityKey(accountId);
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

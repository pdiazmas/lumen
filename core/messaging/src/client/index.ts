/**
 * Cliente del protocolo de mensajería, común a la app y a las pruebas. Junta el motor Olm (con el
 * núcleo nativo en el móvil y en WebAssembly en las pruebas), la API y el almacén local cifrado.
 * No importa nada de servidor: se puede empaquetar en la app.
 */
import {
  ChatContentSchema,
  ONE_TIME_KEY_REFILL_THRESHOLD,
  type AccountBundles,
  type ChatContent,
  type IncomingEnvelope,
  type RegisterDeviceRequest,
  type UploadKeysRequest,
} from '@lumen/contracts';
import {
  E2eError,
  type E2eAddress,
  type LocalIdentity,
  type OlmEngine,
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
  send(req: {
    recipientId: string;
    envelopes: {
      deviceId: number;
      identityKey: string;
      type: 'prekey' | 'message';
      body: string;
    }[];
  }): Promise<{ serverTimestamp: string }>;
  inbox(): Promise<{ envelopes: IncomingEnvelope[]; more: boolean }>;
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

export class MessagingClient {
  private state: DeviceState | null = null;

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
    this.state =
      saved && (await this.isRegistered()) ? saved : await this.registerDevice(saved !== null);
    await this.engine.open({
      identity: this.state.identity,
      address: { name: this.accountId, deviceId: this.state.deviceId },
      records: await this.store.loadRecords(),
    });
    await this.refillOneTimeKeys();
  }

  /** Cifra y envía a todos los dispositivos del destinatario y a nuestros otros dispositivos. */
  async send(recipientId: string, content: ChatContent): Promise<string> {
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
  async sendToMany(recipientIds: string[], content: ChatContent): Promise<void> {
    const failures: unknown[] = [];
    for (const id of new Set([
      ...recipientIds.filter((r) => r !== this.accountId),
      this.accountId,
    ])) {
      await this.sendTo(id, content, true).catch((error: unknown) => failures.push(error));
    }
    if (failures.length) throw failures[0];
  }

  /** Descarga, descifra y valida todo lo pendiente; confirma la recepción al servidor. */
  async fetch(): Promise<FetchResult> {
    const result: FetchResult = {
      messages: [],
      identityChanges: [],
      undecryptable: 0,
      unreadableFrom: [],
    };
    // Lo que llega de un contacto cuya identidad ha cambiado no se confirma: se queda en el
    // servidor y se abre cuando la persona acepta la identidad nueva. Confirmarlo lo perdía.
    const seen = new Set<string>();
    for (;;) {
      const page = await this.api.inbox();
      const fresh = page.envelopes.filter((envelope) => !seen.has(envelope.id));
      const opened: string[] = [];
      for (const envelope of fresh) {
        seen.add(envelope.id);
        if (await this.open(envelope, result)) opened.push(envelope.id);
      }
      if (opened.length) await this.api.ack(opened);
      // Sin nada nuevo en la página solo quedan sobres retenidos: no hay más que hacer por ahora.
      if (!page.more || !fresh.length) return result;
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
  async acceptIdentity(accountId: string): Promise<void> {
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
      const { devices } = await this.api.bundles(recipientId);
      if (!devices.length) {
        if (optional) return { serverTimestamp: content.sentAt };
        throw new E2eError('NO_DEVICES', 'El destinatario no tiene dispositivos.');
      }
      const envelopes = [];
      for (const bundle of devices) {
        const address = { name: recipientId, deviceId: bundle.deviceId };
        if (!(await this.engine.hasSession(address))) {
          await this.persist(this.engine.processBundle(address, bundle));
        }
        const envelope = await this.persist(this.engine.encrypt(address, plaintext));
        envelopes.push({
          deviceId: bundle.deviceId,
          identityKey: bundle.identityKey,
          ...envelope,
        });
      }
      try {
        return await this.api.send({ recipientId, envelopes });
      } catch (error) {
        // La lista de dispositivos ha cambiado mientras cifrábamos: se pide otra vez.
        if ((error as { code?: string }).code !== 'DEVICES_CHANGED' || attempt >= 2) throw error;
      }
    }
  }

  /** false si el sobre se queda sin abrir a la espera de que se acepte una identidad nueva. */
  private async open(envelope: IncomingEnvelope, result: FetchResult): Promise<boolean> {
    const from: E2eAddress = { name: envelope.senderId, deviceId: envelope.senderDeviceId };
    try {
      const plaintext = await this.persist(this.engine.decrypt(from, envelope));
      const parsed = ChatContentSchema.safeParse(
        JSON.parse(utf8Decode(unpad(fromBase64(plaintext)))),
      );
      // Lo que llega descifrado sigue siendo entrada no fiable: se valida igual que en el servidor.
      // Un mensaje de sincronización solo vale si viene de un dispositivo nuestro.
      const valid =
        parsed.success &&
        (parsed.data.conversationWith === undefined || envelope.senderId === this.accountId);
      if (!valid) {
        this.lost(envelope, result);
        return true;
      }
      result.messages.push({
        senderId: envelope.senderId,
        senderDeviceId: envelope.senderDeviceId,
        serverTimestamp: envelope.serverTimestamp,
        content: parsed.data,
      });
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
      records: await this.store.loadRecords(),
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
    if (left >= ONE_TIME_KEY_REFILL_THRESHOLD) return;
    const oneTimeKeys = await this.persist(this.engine.generateOneTimeKeys(ONE_TIME_KEY_BATCH));
    await this.api.uploadKeys({ oneTimeKeys });
  }

  private async remoteIdentityKey(accountId: string): Promise<string | null> {
    const records = await this.store.loadRecords();
    const prefix = `identity:${accountId}.`;
    const key = Object.keys(records).find((k) => k.startsWith(prefix));
    return key ? (records[key] ?? null) : null;
  }

  private async persist<T>(op: Promise<{ result: T; changes: RecordChanges }>): Promise<T> {
    const { result, changes } = await op;
    if (Object.keys(changes).length) await this.store.applyChanges(changes);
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

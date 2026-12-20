/**
 * Cliente del protocolo de mensajería, común a la app y a las pruebas. Junta el motor Signal
 * (nativo en el móvil, libsignal de Node en las pruebas), la API y el almacén local cifrado.
 * No importa nada de servidor: se puede empaquetar en la app.
 */
import {
  ChatContentSchema,
  PREKEY_REFILL_THRESHOLD,
  type AccountBundles,
  type ChatContent,
  type IncomingEnvelope,
  type RegisterDeviceRequest,
  type UploadPreKeysRequest,
} from '@lumen/contracts';
import {
  SignalError,
  type LocalIdentity,
  type RecordChanges,
  type SignalAddress,
  type SignalEngine,
} from '@lumen/crypto/engine';
import { fromBase64, toBase64, utf8Decode, utf8Encode } from './bytes';
import { pad, unpad } from './padding';

export * from './bytes';

/** Llamadas al servidor. La app las hace con su cliente HTTP; las pruebas, contra el servidor real. */
export interface MessagingApi {
  register(req: RegisterDeviceRequest): Promise<{ deviceId: number }>;
  uploadPreKeys(req: UploadPreKeysRequest): Promise<void>;
  preKeyCount(): Promise<{ preKeys: number; kyberPreKeys: number }>;
  bundles(accountId: string): Promise<AccountBundles>;
  send(req: {
    recipientId: string;
    envelopes: {
      deviceId: number;
      registrationId: number;
      type: 'prekey' | 'whisper';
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
  nextPreKeyId: number;
  nextKyberPreKeyId: number;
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
}

const PREKEY_BATCH = 100;
const PLACEHOLDER_DEVICE = 1;

export class MessagingClient {
  private state: DeviceState | null = null;

  constructor(
    private readonly accountId: string,
    private readonly engine: SignalEngine,
    private readonly api: MessagingApi,
    private readonly store: DeviceStore,
  ) {}

  get deviceId(): number | null {
    return this.state?.deviceId ?? null;
  }

  /** Abre el motor con el estado guardado o da de alta el dispositivo la primera vez. */
  async start(): Promise<void> {
    this.state = (await this.store.loadState()) ?? (await this.registerDevice());
    await this.engine.open({
      identity: this.state.identity,
      address: { name: this.accountId, deviceId: this.state.deviceId },
      records: await this.store.loadRecords(),
    });
    await this.refillPreKeys();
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
    const result: FetchResult = { messages: [], identityChanges: [], undecryptable: 0 };
    for (;;) {
      const page = await this.api.inbox();
      for (const envelope of page.envelopes) await this.open(envelope, result);
      if (page.envelopes.length) await this.api.ack(page.envelopes.map((e) => e.id));
      if (!page.more) return result;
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
        throw new SignalError('INVALID_MESSAGE', 'El destinatario no tiene dispositivos.');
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
          registrationId: bundle.registrationId,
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

  private async open(envelope: IncomingEnvelope, result: FetchResult) {
    const from: SignalAddress = { name: envelope.senderId, deviceId: envelope.senderDeviceId };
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
        result.undecryptable++;
        return;
      }
      result.messages.push({
        senderId: envelope.senderId,
        senderDeviceId: envelope.senderDeviceId,
        serverTimestamp: envelope.serverTimestamp,
        content: parsed.data,
      });
    } catch (error) {
      if (error instanceof SignalError && error.code === 'UNTRUSTED_IDENTITY') {
        if (!result.identityChanges.includes(envelope.senderId))
          result.identityChanges.push(envelope.senderId);
      } else {
        result.undecryptable++;
      }
    }
  }

  private async registerDevice(): Promise<DeviceState> {
    const identity = await this.engine.createIdentity();
    await this.engine.open({
      identity,
      address: { name: this.accountId, deviceId: PLACEHOLDER_DEVICE },
      records: {},
    });
    const signedPreKey = await this.persist(this.engine.generateSignedPreKey(1));
    const [lastResort] = await this.persist(this.engine.generateKyberPreKeys(1, 1, true));
    const preKeys = await this.persist(this.engine.generatePreKeys(1, PREKEY_BATCH));
    const kyberPreKeys = await this.persist(
      this.engine.generateKyberPreKeys(2, PREKEY_BATCH, false),
    );
    const { deviceId } = await this.api.register({
      registrationId: identity.registrationId,
      identityKey: identity.publicKey,
      signedPreKey,
      lastResortKyberPreKey: lastResort!,
      preKeys,
      kyberPreKeys,
    });
    const state: DeviceState = {
      identity,
      deviceId,
      nextPreKeyId: PREKEY_BATCH + 1,
      nextKyberPreKeyId: PREKEY_BATCH + 2,
    };
    await this.store.saveState(state);
    return state;
  }

  /** Sube más prekeys cuando quedan pocas, para que nadie tenga que usar la de último recurso. */
  private async refillPreKeys() {
    const state = this.requireState();
    const counts = await this.api.preKeyCount();
    const upload: UploadPreKeysRequest = { preKeys: [], kyberPreKeys: [] };
    if (counts.preKeys < PREKEY_REFILL_THRESHOLD) {
      upload.preKeys = await this.persist(
        this.engine.generatePreKeys(state.nextPreKeyId, PREKEY_BATCH),
      );
      state.nextPreKeyId += PREKEY_BATCH;
    }
    if (counts.kyberPreKeys < PREKEY_REFILL_THRESHOLD) {
      upload.kyberPreKeys = await this.persist(
        this.engine.generateKyberPreKeys(state.nextKyberPreKeyId, PREKEY_BATCH, false),
      );
      state.nextKyberPreKeyId += PREKEY_BATCH;
    }
    if (!upload.preKeys.length && !upload.kyberPreKeys.length) return;
    await this.store.saveState(state);
    await this.api.uploadPreKeys(upload);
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

  private requireState(): DeviceState {
    if (!this.state) throw new Error('Mensajería sin iniciar');
    return this.state;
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

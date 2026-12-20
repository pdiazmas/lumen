/**
 * Motor del protocolo Signal para Node sobre la implementación oficial libsignal (MSG-01, SEC-17).
 * Sirve para las pruebas y las herramientas; la app usa el módulo nativo con la misma interfaz.
 * El servidor nunca descifra mensajes (SEC-18): solo guarda y reparte claves públicas.
 */
import type * as LibsignalTypes from '@signalapp/libsignal-client';
import {
  recordKey,
  SAFETY_NUMBER_ITERATIONS,
  SAFETY_NUMBER_VERSION,
  SignalError,
  type B64,
  type DeviceBundle,
  type EngineState,
  type Envelope,
  type LocalIdentity,
  type Op,
  type PreKeyPublic,
  type RecordChanges,
  type SafetyNumber,
  type SignalAddress,
  type SignalEngine,
  type SignedPreKeyPublic,
} from './engine';

export * from './engine';

type Libsignal = typeof LibsignalTypes;
type Address = LibsignalTypes.ProtocolAddress;

let libPromise: Promise<Libsignal> | null = null;
function loadLibsignal(): Promise<Libsignal> {
  libPromise ??= Promise.resolve(require('@signalapp/libsignal-client') as Libsignal);
  return libPromise;
}

const toB64 = (bytes: Uint8Array): B64 => Buffer.from(bytes).toString('base64');
const fromB64 = (value: B64): Uint8Array<ArrayBuffer> =>
  new Uint8Array(Buffer.from(value, 'base64'));
const utf8 = (value: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(value, 'utf8'));

/** Registro de un número aleatorio entre 1 y 16380, como pide el protocolo. */
const newRegistrationId = (lib: Libsignal) => {
  const random = lib.PrivateKey.generate().serialize();
  return 1 + ((((random[0] ?? 0) << 8) | (random[1] ?? 0)) % 16380);
};

export class NodeSignalEngine implements SignalEngine {
  private constructor(private readonly lib: Libsignal) {}
  private store: KeyValueStore | null = null;
  private address: Address | null = null;

  static async create(): Promise<NodeSignalEngine> {
    return new NodeSignalEngine(await loadLibsignal());
  }

  async createIdentity(): Promise<LocalIdentity> {
    const pair = this.lib.IdentityKeyPair.generate();
    return {
      registrationId: newRegistrationId(this.lib),
      publicKey: toB64(pair.publicKey.serialize()),
      identityKeyPair: toB64(pair.serialize()),
    };
  }

  async open(state: EngineState): Promise<void> {
    const identity = this.lib.IdentityKeyPair.deserialize(fromB64(state.identity.identityKeyPair));
    this.store = new KeyValueStore(this.lib, identity, state.identity.registrationId, {
      ...state.records,
    });
    this.address = this.addr(state.address);
  }

  async generatePreKeys(startId: number, count: number): Promise<Op<PreKeyPublic[]>> {
    return this.track(async (store) => {
      const keys: PreKeyPublic[] = [];
      for (let keyId = startId; keyId < startId + count; keyId++) {
        const key = this.lib.PrivateKey.generate();
        await store.savePreKey(keyId, this.lib.PreKeyRecord.new(keyId, key.getPublicKey(), key));
        keys.push({ keyId, publicKey: toB64(key.getPublicKey().serialize()) });
      }
      return keys;
    });
  }

  async generateSignedPreKey(keyId: number): Promise<Op<SignedPreKeyPublic>> {
    return this.track(async (store) => {
      const key = this.lib.PrivateKey.generate();
      const publicKey = key.getPublicKey();
      const signature = store.identity.privateKey.sign(publicKey.serialize());
      await store.saveSignedPreKey(
        keyId,
        this.lib.SignedPreKeyRecord.new(keyId, Date.now(), publicKey, key, signature),
      );
      return { keyId, publicKey: toB64(publicKey.serialize()), signature: toB64(signature) };
    });
  }

  async generateKyberPreKeys(
    startId: number,
    count: number,
    lastResort: boolean,
  ): Promise<Op<SignedPreKeyPublic[]>> {
    return this.track(async (store) => {
      const keys: SignedPreKeyPublic[] = [];
      for (let keyId = startId; keyId < startId + count; keyId++) {
        const pair = this.lib.KEMKeyPair.generate();
        const publicKey = pair.getPublicKey().serialize();
        const signature = store.identity.privateKey.sign(publicKey);
        const record = this.lib.KyberPreKeyRecord.new(keyId, Date.now(), pair, signature);
        store.putKyber(keyId, record, lastResort);
        keys.push({ keyId, publicKey: toB64(publicKey), signature: toB64(signature) });
      }
      return keys;
    });
  }

  async hasSession(remote: SignalAddress): Promise<boolean> {
    const session = await this.requireStore().getSession(this.addr(remote));
    return session?.hasCurrentState() ?? false;
  }

  async processBundle(remote: SignalAddress, b: DeviceBundle): Promise<Op<null>> {
    return this.track(async (store) => {
      const { lib } = this;
      const bundle = lib.PreKeyBundle.new(
        b.registrationId,
        b.deviceId,
        b.preKey?.keyId ?? null,
        b.preKey ? lib.PublicKey.deserialize(fromB64(b.preKey.publicKey)) : null,
        b.signedPreKey.keyId,
        lib.PublicKey.deserialize(fromB64(b.signedPreKey.publicKey)),
        fromB64(b.signedPreKey.signature),
        lib.PublicKey.deserialize(fromB64(b.identityKey)),
        b.kyberPreKey.keyId,
        lib.KEMPublicKey.deserialize(fromB64(b.kyberPreKey.publicKey)),
        fromB64(b.kyberPreKey.signature),
      );
      await this.mapErrors(() =>
        lib.processPreKeyBundle(bundle, this.addr(remote), this.requireAddress(), store, store),
      );
      return null;
    });
  }

  async encrypt(remote: SignalAddress, plaintext: B64): Promise<Op<Envelope>> {
    return this.track(async (store) => {
      const msg = await this.mapErrors(() =>
        this.lib.signalEncrypt(
          fromB64(plaintext),
          this.addr(remote),
          this.requireAddress(),
          store,
          store,
        ),
      );
      const type = msg.type() === this.lib.CiphertextMessageType.PreKey ? 'prekey' : 'whisper';
      return { type, body: toB64(msg.serialize()) };
    });
  }

  async decrypt(remote: SignalAddress, envelope: Envelope): Promise<Op<B64>> {
    return this.track(async (store) => {
      const { lib } = this;
      const from = this.addr(remote);
      const body = fromB64(envelope.body);
      const plaintext = await this.mapErrors(() =>
        envelope.type === 'prekey'
          ? lib.signalDecryptPreKey(
              lib.PreKeySignalMessage.deserialize(body),
              from,
              this.requireAddress(),
              store,
              store,
              store,
              store,
              store,
            )
          : lib.signalDecrypt(
              lib.SignalMessage.deserialize(body),
              from,
              this.requireAddress(),
              store,
              store,
            ),
      );
      return toB64(plaintext);
    });
  }

  async trustIdentity(remote: SignalAddress, identityKey: B64): Promise<Op<null>> {
    return this.track(async (store) => {
      await store.saveIdentity(
        this.addr(remote),
        this.lib.PublicKey.deserialize(fromB64(identityKey)),
      );
      return null;
    });
  }

  async safetyNumber(remoteName: string, remoteIdentityKey: B64): Promise<SafetyNumber> {
    const fingerprint = this.fingerprint(remoteName, remoteIdentityKey);
    return {
      displayable: fingerprint.displayableFingerprint().toString(),
      scannable: toB64(fingerprint.scannableFingerprint().toBuffer()),
    };
  }

  async matchesScanned(remoteName: string, remoteIdentityKey: B64, scanned: B64): Promise<boolean> {
    const ours = this.fingerprint(remoteName, remoteIdentityKey).scannableFingerprint();
    try {
      return ours.compare(this.lib.ScannableFingerprint._fromBuffer(fromB64(scanned)));
    } catch {
      return false;
    }
  }

  private fingerprint(remoteName: string, remoteIdentityKey: B64) {
    const store = this.requireStore();
    return this.lib.Fingerprint.new(
      SAFETY_NUMBER_ITERATIONS,
      SAFETY_NUMBER_VERSION,
      utf8(this.requireAddress().name()),
      store.identity.publicKey,
      utf8(remoteName),
      this.lib.PublicKey.deserialize(fromB64(remoteIdentityKey)),
    );
  }

  private async track<T>(run: (store: KeyValueStore) => Promise<T>): Promise<Op<T>> {
    const store = this.requireStore();
    store.beginChanges();
    const result = await run(store);
    return { result, changes: store.takeChanges() };
  }

  private async mapErrors<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      const { ErrorCode } = this.lib;
      if (code === ErrorCode.UntrustedIdentity) throw new SignalError('UNTRUSTED_IDENTITY');
      if (code === ErrorCode.DuplicatedMessage) throw new SignalError('DUPLICATE_MESSAGE');
      if (error instanceof SignalError) throw error;
      throw new SignalError('INVALID_MESSAGE');
    }
  }

  private addr(a: SignalAddress): Address {
    return this.lib.ProtocolAddress.new(a.name, a.deviceId);
  }
  private requireStore(): KeyValueStore {
    if (!this.store) throw new Error('Motor Signal sin abrir');
    return this.store;
  }
  private requireAddress(): Address {
    if (!this.address) throw new Error('Motor Signal sin abrir');
    return this.address;
  }
}

/**
 * Almacenes de libsignal sobre un mapa clave-valor, con registro de cambios.
 * Confianza en el primer uso: si la identidad de un contacto cambia, se rechaza hasta que el
 * usuario la acepte (`trustIdentity`).
 */
class KeyValueStore {
  private changes: RecordChanges = {};

  constructor(
    private readonly lib: Libsignal,
    readonly identity: LibsignalTypes.IdentityKeyPair,
    private readonly registrationId: number,
    private readonly records: Record<string, B64>,
  ) {}

  beginChanges() {
    this.changes = {};
  }
  takeChanges(): RecordChanges {
    const changes = this.changes;
    this.changes = {};
    return changes;
  }

  private get(key: string): Uint8Array<ArrayBuffer> | null {
    const value = this.records[key];
    return value === undefined ? null : fromB64(value);
  }
  private require(key: string): Uint8Array<ArrayBuffer> {
    const value = this.get(key);
    if (!value) throw new Error(`Registro ${key.split(':')[0]} no encontrado`);
    return value;
  }
  private set(key: string, value: Uint8Array) {
    const encoded = toB64(value);
    this.records[key] = encoded;
    this.changes[key] = encoded;
  }
  private remove(key: string) {
    delete this.records[key];
    this.changes[key] = null;
  }
  private name(a: Address): SignalAddress {
    return { name: a.name(), deviceId: a.deviceId() };
  }

  // SessionStore
  async saveSession(a: Address, record: LibsignalTypes.SessionRecord) {
    this.set(recordKey.session(this.name(a)), record.serialize());
  }
  async getSession(a: Address) {
    const value = this.get(recordKey.session(this.name(a)));
    return value ? this.lib.SessionRecord.deserialize(value) : null;
  }
  async getExistingSessions(addresses: Address[]) {
    return addresses.map((a) =>
      this.lib.SessionRecord.deserialize(this.require(recordKey.session(this.name(a)))),
    );
  }

  // IdentityKeyStore
  async getIdentityKey() {
    return this.identity.privateKey;
  }
  async getIdentityKeyPair() {
    return this.identity;
  }
  async getLocalRegistrationId() {
    return this.registrationId;
  }
  async saveIdentity(a: Address, key: LibsignalTypes.PublicKey) {
    const recordName = recordKey.identity(this.name(a));
    const previous = this.get(recordName);
    const serialized = key.serialize();
    if (previous && Buffer.from(previous).equals(Buffer.from(serialized))) {
      return this.lib.IdentityChange.NewOrUnchanged;
    }
    this.set(recordName, serialized);
    return previous
      ? this.lib.IdentityChange.ReplacedExisting
      : this.lib.IdentityChange.NewOrUnchanged;
  }
  async isTrustedIdentity(a: Address, key: LibsignalTypes.PublicKey) {
    const previous = this.get(recordKey.identity(this.name(a)));
    return previous === null || Buffer.from(previous).equals(Buffer.from(key.serialize()));
  }
  async getIdentity(a: Address) {
    const value = this.get(recordKey.identity(this.name(a)));
    return value ? this.lib.PublicKey.deserialize(value) : null;
  }
  async recordReceivedIdentity() {}

  // PreKeyStore
  async savePreKey(id: number, record: LibsignalTypes.PreKeyRecord) {
    this.set(recordKey.preKey(id), record.serialize());
  }
  async getPreKey(id: number) {
    return this.lib.PreKeyRecord.deserialize(this.require(recordKey.preKey(id)));
  }
  async removePreKey(id: number) {
    this.remove(recordKey.preKey(id));
  }

  // SignedPreKeyStore
  async saveSignedPreKey(id: number, record: LibsignalTypes.SignedPreKeyRecord) {
    this.set(recordKey.signedPreKey(id), record.serialize());
  }
  async getSignedPreKey(id: number) {
    return this.lib.SignedPreKeyRecord.deserialize(this.require(recordKey.signedPreKey(id)));
  }

  // KyberPreKeyStore
  putKyber(id: number, record: LibsignalTypes.KyberPreKeyRecord, lastResort: boolean) {
    this.set(
      lastResort ? recordKey.lastResortKyber(id) : recordKey.kyberPreKey(id),
      record.serialize(),
    );
  }
  async saveKyberPreKey(id: number, record: LibsignalTypes.KyberPreKeyRecord) {
    this.putKyber(id, record, false);
  }
  async getKyberPreKey(id: number) {
    const value =
      this.get(recordKey.kyberPreKey(id)) ?? this.require(recordKey.lastResortKyber(id));
    return this.lib.KyberPreKeyRecord.deserialize(value);
  }
  async markKyberPreKeyUsed(id: number, signedPreKeyId: number, baseKey: LibsignalTypes.PublicKey) {
    if (this.get(recordKey.kyberPreKey(id))) {
      this.remove(recordKey.kyberPreKey(id));
      return;
    }
    const used = recordKey.usedBase(id, signedPreKeyId, toB64(baseKey.serialize()));
    if (this.get(used)) throw new SignalError('DUPLICATE_MESSAGE');
    this.set(used, new Uint8Array([1]));
  }
}

/**
 * Protocolo Signal (cifrado de extremo a extremo de la Mensajería, MSG-01, SEC-17) mediante la
 * implementación oficial libsignal. Esta entrada solo funciona en Node (pruebas y herramientas);
 * en la app se usará un módulo nativo con la misma interfaz (fase 2, ver docs/DECISIONES.md).
 * El servidor nunca descifra mensajes (SEC-18): solo guarda y reparte claves públicas.
 */
import type * as LibsignalTypes from '@signalapp/libsignal-client';

export type Bytes = Uint8Array<ArrayBuffer>;
type Libsignal = typeof LibsignalTypes;
let libPromise: Promise<Libsignal> | null = null;
export function loadLibsignal(): Promise<Libsignal> {
  libPromise ??= Promise.resolve(require('@signalapp/libsignal-client') as Libsignal);
  return libPromise;
}

export interface PublicBundle {
  registrationId: number;
  deviceId: number;
  identityKey: Bytes;
  preKeyId: number;
  preKey: Bytes;
  signedPreKeyId: number;
  signedPreKey: Bytes;
  signedPreKeySignature: Bytes;
  kyberPreKeyId: number;
  kyberPreKey: Bytes;
  kyberPreKeySignature: Bytes;
}

export interface Envelope {
  type: 'prekey' | 'whisper';
  body: Bytes;
}

/**
 * Un dispositivo con su identidad y sus almacenes en memoria. En la app, los almacenes
 * se guardan cifrados en el Keychain o el Keystore.
 */
export class SignalDevice {
  private constructor(
    private readonly lib: Libsignal,
    readonly address: LibsignalTypes.ProtocolAddress,
    private readonly store: MemoryStore,
  ) {}

  static async create(name: string, deviceId = 1): Promise<SignalDevice> {
    const lib = await loadLibsignal();
    const identity = lib.IdentityKeyPair.generate();
    const registrationId = 1 + Math.floor(Math.random() * 16380);
    const store = new MemoryStore(lib, identity, registrationId);
    return new SignalDevice(lib, lib.ProtocolAddress.new(name, deviceId), store);
  }

  /** Publica un paquete de claves de un solo uso (prekey + firmada + poscuántica Kyber). */
  async publishBundle(
    ids = { preKeyId: 1, signedPreKeyId: 1, kyberPreKeyId: 1 },
  ): Promise<PublicBundle> {
    const { lib, store } = this;
    const identity = store.identity;
    const preKey = lib.PrivateKey.generate();
    const signed = lib.PrivateKey.generate();
    const signedSig = identity.privateKey.sign(signed.getPublicKey().serialize());
    const kyber = lib.KEMKeyPair.generate();
    const kyberSig = identity.privateKey.sign(kyber.getPublicKey().serialize());
    const now = Date.now();
    await store.savePreKey(
      ids.preKeyId,
      lib.PreKeyRecord.new(ids.preKeyId, preKey.getPublicKey(), preKey),
    );
    await store.saveSignedPreKey(
      ids.signedPreKeyId,
      lib.SignedPreKeyRecord.new(ids.signedPreKeyId, now, signed.getPublicKey(), signed, signedSig),
    );
    await store.saveKyberPreKey(
      ids.kyberPreKeyId,
      lib.KyberPreKeyRecord.new(ids.kyberPreKeyId, now, kyber, kyberSig),
    );
    return {
      registrationId: store.registrationId,
      deviceId: this.address.deviceId(),
      identityKey: identity.publicKey.serialize(),
      preKeyId: ids.preKeyId,
      preKey: preKey.getPublicKey().serialize(),
      signedPreKeyId: ids.signedPreKeyId,
      signedPreKey: signed.getPublicKey().serialize(),
      signedPreKeySignature: signedSig,
      kyberPreKeyId: ids.kyberPreKeyId,
      kyberPreKey: kyber.getPublicKey().serialize(),
      kyberPreKeySignature: kyberSig,
    };
  }

  /** Inicia una sesión con otro dispositivo a partir de su paquete público (X3DH/PQXDH). */
  async startSession(remote: LibsignalTypes.ProtocolAddress, b: PublicBundle): Promise<void> {
    const { lib } = this;
    const bundle = lib.PreKeyBundle.new(
      b.registrationId,
      b.deviceId,
      b.preKeyId,
      lib.PublicKey.deserialize(b.preKey),
      b.signedPreKeyId,
      lib.PublicKey.deserialize(b.signedPreKey),
      b.signedPreKeySignature,
      lib.PublicKey.deserialize(b.identityKey),
      b.kyberPreKeyId,
      lib.KEMPublicKey.deserialize(b.kyberPreKey),
      b.kyberPreKeySignature,
    );
    await lib.processPreKeyBundle(bundle, remote, this.address, this.store, this.store);
  }

  async encrypt(remote: LibsignalTypes.ProtocolAddress, plaintext: Bytes): Promise<Envelope> {
    const msg = await this.lib.signalEncrypt(
      plaintext,
      remote,
      this.address,
      this.store,
      this.store,
    );
    const type = msg.type() === this.lib.CiphertextMessageType.PreKey ? 'prekey' : 'whisper';
    return { type, body: msg.serialize() };
  }

  async decrypt(remote: LibsignalTypes.ProtocolAddress, env: Envelope): Promise<Bytes> {
    const { lib, store } = this;
    if (env.type === 'prekey') {
      return lib.signalDecryptPreKey(
        lib.PreKeySignalMessage.deserialize(env.body),
        remote,
        this.address,
        store,
        store,
        store,
        store,
        store,
      );
    }
    return lib.signalDecrypt(
      lib.SignalMessage.deserialize(env.body),
      remote,
      this.address,
      store,
      store,
    );
  }

  /** Huella de seguridad para comparar en persona (número de seguridad). */
  identityFingerprint(): Bytes {
    return this.store.identity.publicKey.serialize();
  }
}

class MemoryStore {
  private sessions = new Map<string, Bytes>();
  private identities = new Map<string, Bytes>();
  private preKeys = new Map<number, Bytes>();
  private signedPreKeys = new Map<number, Bytes>();
  private kyberPreKeys = new Map<number, Bytes>();

  constructor(
    private readonly lib: Libsignal,
    readonly identity: LibsignalTypes.IdentityKeyPair,
    readonly registrationId: number,
  ) {}

  private key(a: LibsignalTypes.ProtocolAddress) {
    return `${a.name()}.${a.deviceId()}`;
  }
  // SessionStore
  async saveSession(a: LibsignalTypes.ProtocolAddress, r: LibsignalTypes.SessionRecord) {
    this.sessions.set(this.key(a), r.serialize());
  }
  async getSession(a: LibsignalTypes.ProtocolAddress) {
    const s = this.sessions.get(this.key(a));
    return s ? this.lib.SessionRecord.deserialize(s) : null;
  }
  async getExistingSessions(addresses: LibsignalTypes.ProtocolAddress[]) {
    return addresses.map((a) => {
      const s = this.sessions.get(this.key(a));
      if (!s) throw new Error('Sesión no encontrada');
      return this.lib.SessionRecord.deserialize(s);
    });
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
  async saveIdentity(a: LibsignalTypes.ProtocolAddress, key: LibsignalTypes.PublicKey) {
    const k = this.key(a);
    const prev = this.identities.get(k);
    this.identities.set(k, key.serialize());
    const changed =
      prev !== undefined && Buffer.compare(Buffer.from(prev), Buffer.from(key.serialize())) !== 0;
    return changed
      ? this.lib.IdentityChange.ReplacedExisting
      : this.lib.IdentityChange.NewOrUnchanged;
  }
  /** Confianza en el primer uso; un cambio de identidad se rechaza hasta que el usuario lo confirme. */
  async isTrustedIdentity(a: LibsignalTypes.ProtocolAddress, key: LibsignalTypes.PublicKey) {
    const prev = this.identities.get(this.key(a));
    return (
      prev === undefined || Buffer.compare(Buffer.from(prev), Buffer.from(key.serialize())) === 0
    );
  }
  async getIdentity(a: LibsignalTypes.ProtocolAddress) {
    const k = this.identities.get(this.key(a));
    return k ? this.lib.PublicKey.deserialize(k) : null;
  }
  async recordReceivedIdentity() {}
  // PreKeyStore
  async savePreKey(id: number, r: LibsignalTypes.PreKeyRecord) {
    this.preKeys.set(id, r.serialize());
  }
  async getPreKey(id: number) {
    const r = this.preKeys.get(id);
    if (!r) throw new Error('Prekey no encontrada');
    return this.lib.PreKeyRecord.deserialize(r);
  }
  async removePreKey(id: number) {
    this.preKeys.delete(id);
  }
  // SignedPreKeyStore
  async saveSignedPreKey(id: number, r: LibsignalTypes.SignedPreKeyRecord) {
    this.signedPreKeys.set(id, r.serialize());
  }
  async getSignedPreKey(id: number) {
    const r = this.signedPreKeys.get(id);
    if (!r) throw new Error('Prekey firmada no encontrada');
    return this.lib.SignedPreKeyRecord.deserialize(r);
  }
  // KyberPreKeyStore
  async saveKyberPreKey(id: number, r: LibsignalTypes.KyberPreKeyRecord) {
    this.kyberPreKeys.set(id, r.serialize());
  }
  async getKyberPreKey(id: number) {
    const r = this.kyberPreKeys.get(id);
    if (!r) throw new Error('Prekey Kyber no encontrada');
    return this.lib.KyberPreKeyRecord.deserialize(r);
  }
  async markKyberPreKeyUsed(id: number) {
    this.kyberPreKeys.delete(id);
  }
}

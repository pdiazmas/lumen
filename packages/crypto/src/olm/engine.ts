/**
 * Motor de mensajería cifrada de extremo a extremo (MSG-01, SEC-17) sobre Olm, el doble trinquete
 * de vodozemac. La criptografía la hace el núcleo en Rust de este paquete; aquí solo se decide qué
 * estado se guarda y cuándo se confía en una identidad. El mismo código corre en el móvil (con el
 * núcleo nativo), en la web y en Node (con el núcleo en WebAssembly).
 *
 * El motor guarda su estado en memoria y cada operación devuelve los registros que han cambiado,
 * para que quien lo usa los persista cifrados (en la app, en la base de datos local con SQLCipher).
 * El estado nunca sale del dispositivo. Este archivo no carga ningún núcleo: se puede usar en la app.
 */

/** Bytes en base64 estándar: así cruzan al núcleo y a la red. */
export type B64 = string;

/** Llamada al núcleo en Rust: método y entrada en JSON; devuelve la salida en JSON o lanza un
 * error cuyo mensaje es el código (`INVALID_MESSAGE`…). */
export type OlmCall = (method: string, input: string) => string | Promise<string>;

export interface LocalIdentity {
  /** Clave Curve25519 de identidad: la que se publica y la que compara el número de seguridad. */
  identityKey: B64;
  /** Clave Ed25519 que firma las claves publicadas. */
  signingKey: B64;
}

export interface E2eAddress {
  /** Id de la cuenta. */
  name: string;
  deviceId: number;
}

export interface EngineState {
  identity: LocalIdentity;
  address: E2eAddress;
  /** Registros guardados por clave (ver `recordKey`). */
  records: Record<string, string>;
}

/** Cambios de una operación: un valor nuevo o `null` para borrar. */
export type RecordChanges = Record<string, string | null>;

export interface Op<T> {
  result: T;
  changes: RecordChanges;
  /** Lo que había en cada clave tocada (null si no existía), para poder deshacer. */
  previous: RecordChanges;
}

/** Clave publicada (de un solo uso o de reserva), firmada con la clave de firma del dispositivo. */
export interface SignedKey {
  keyId: string;
  publicKey: B64;
  signature: B64;
}

/** Lo que publica un dispositivo para que otros abran sesión con él. */
export interface DeviceBundle {
  deviceId: number;
  identityKey: B64;
  signingKey: B64;
  /** De reserva: se usa si se han agotado las de un solo uso. */
  fallbackKey: SignedKey;
  oneTimeKey?: SignedKey;
}

export interface Envelope {
  type: 'prekey' | 'message';
  body: B64;
}

export interface SafetyNumber {
  /** 60 cifras para comparar a la vista. */
  displayable: string;
  /** Contenido del código QR. */
  scannable: B64;
}

/** Errores que la app distingue por su código. */
/** `NO_DEVICES`: la otra persona no tiene ningún dispositivo registrado al que cifrar. */
export type E2eErrorCode =
  'UNTRUSTED_IDENTITY' | 'DUPLICATE_MESSAGE' | 'INVALID_MESSAGE' | 'NO_DEVICES';

export class E2eError extends Error {
  constructor(
    readonly code: E2eErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'E2eError';
  }
}

/** Claves de los registros persistidos. */
export const recordKey = {
  /** La cuenta Olm: claves de identidad y las privadas de un solo uso y de reserva. */
  account: 'account',
  session: (a: E2eAddress) => `session:${a.name}.${a.deviceId}`,
  /**
   * La sesión anterior con ese dispositivo. Si dos personas se escriben por primera vez a la vez,
   * cada una abre la suya: se guardan las dos para poder leer lo que llegue por cualquiera.
   */
  previousSession: (a: E2eAddress) => `session:previous/${a.name}.${a.deviceId}`,
  identity: (a: E2eAddress) => `identity:${a.name}.${a.deviceId}`,
};

interface Encrypted {
  session: string;
  type: Envelope['type'];
  body: B64;
}

/**
 * Confianza en el primer uso: la primera identidad que vemos de un dispositivo queda fijada. Si
 * cambia, nada se cifra ni se descifra con ella hasta que el usuario la acepte (`trustIdentity`).
 */
export class OlmEngine {
  private state: EngineState | null = null;
  private changes: RecordChanges = {};
  private previous: RecordChanges = {};

  constructor(private readonly core: OlmCall) {}

  /** Cuenta nueva. Su estado va en los cambios; la identidad pública, en el resultado. */
  async createIdentity(): Promise<Op<LocalIdentity>> {
    const created = await this.call<LocalIdentity & { account: string }>('account.new', {});
    return {
      result: { identityKey: created.identityKey, signingKey: created.signingKey },
      changes: { [recordKey.account]: created.account },
      previous: {},
    };
  }

  /** Carga el estado de un dispositivo. Las operaciones siguientes actúan sobre él. */
  async open(state: EngineState): Promise<void> {
    this.state = { ...state, records: { ...state.records } };
  }

  async generateOneTimeKeys(count: number): Promise<Op<SignedKey[]>> {
    return this.track(async () => {
      const out = await this.call<{ account: string; keys: SignedKey[] }>('account.oneTimeKeys', {
        account: this.account(),
        count,
      });
      this.set(recordKey.account, out.account);
      return out.keys;
    });
  }

  /** Clave de reserva nueva; la anterior sigue valiendo para los mensajes ya en camino. */
  async rotateFallbackKey(): Promise<Op<SignedKey>> {
    return this.track(async () => {
      const out = await this.call<{ account: string; keys: SignedKey[] }>('account.fallbackKey', {
        account: this.account(),
      });
      this.set(recordKey.account, out.account);
      const [key] = out.keys;
      if (!key) throw new E2eError('INVALID_MESSAGE');
      return key;
    });
  }

  async hasSession(remote: E2eAddress): Promise<boolean> {
    return this.get(recordKey.session(remote)) !== null;
  }

  /** false si este dispositivo publica ahora una identidad distinta de la que teníamos aceptada. */
  async trusts(remote: E2eAddress, identityKey: B64): Promise<boolean> {
    const pinned = this.get(recordKey.identity(remote));
    return pinned === null || pinned === identityKey;
  }

  /** true si de esta persona ya conocíamos algún dispositivo, pero no este (SEG-44). */
  async isNewDeviceOf(remote: E2eAddress): Promise<boolean> {
    if (this.get(recordKey.identity(remote)) !== null) return false;
    const others = recordKey.identity({ name: remote.name, deviceId: 0 }).slice(0, -1);
    return Object.keys(this.requireState().records).some((key) => key.startsWith(others));
  }

  /** Abre sesión con un dispositivo con las claves que ha publicado. */
  async processBundle(remote: E2eAddress, bundle: DeviceBundle): Promise<Op<null>> {
    return this.track(async () => {
      this.assertTrusted(remote, bundle.identityKey);
      const { session } = await this.call<{ session: string }>('session.outbound', {
        account: this.account(),
        identityKey: bundle.identityKey,
        signingKey: bundle.signingKey,
        oneTimeKey: bundle.oneTimeKey ?? bundle.fallbackKey,
      });
      this.set(recordKey.identity(remote), bundle.identityKey);
      this.set(recordKey.session(remote), session);
      return null;
    });
  }

  async encrypt(remote: E2eAddress, plaintext: B64): Promise<Op<Envelope>> {
    return this.track(async () => {
      const session = this.get(recordKey.session(remote));
      if (!session) throw new E2eError('INVALID_MESSAGE', 'Sin sesión con el destinatario');
      const out = await this.call<Encrypted>('session.encrypt', { session, plaintext });
      this.set(recordKey.session(remote), out.session);
      return { type: out.type, body: out.body };
    });
  }

  async decrypt(remote: E2eAddress, envelope: Envelope): Promise<Op<B64>> {
    return this.track(async () => {
      const session = this.get(recordKey.session(remote));
      if (session && (envelope.type === 'message' || (await this.matches(session, envelope)))) {
        return this.decryptWith(remote, session, envelope);
      }
      if (envelope.type !== 'prekey') throw new E2eError('INVALID_MESSAGE');
      const out = await this.call<{
        account: string;
        session: string;
        plaintext: B64;
        identityKey: B64;
      }>('session.inbound', { account: this.account(), body: envelope.body });
      this.assertTrusted(remote, out.identityKey);
      this.set(recordKey.account, out.account);
      this.set(recordKey.identity(remote), out.identityKey);
      // La que había no se tira: el otro puede seguir escribiendo por ella (primeros mensajes cruzados).
      if (session) this.set(recordKey.previousSession(remote), session);
      this.set(recordKey.session(remote), out.session);
      return out.plaintext;
    });
  }

  /** Descifra con la sesión en uso y, si no es de ella, con la anterior. */
  private async decryptWith(remote: E2eAddress, session: string, envelope: Envelope) {
    const open = (with_: string) =>
      this.call<{ session: string; plaintext: B64 }>('session.decrypt', {
        session: with_,
        type: envelope.type,
        body: envelope.body,
      });
    try {
      const out = await open(session);
      this.set(recordKey.session(remote), out.session);
      return out.plaintext;
    } catch (error) {
      const previous = this.get(recordKey.previousSession(remote));
      const repeated = error instanceof E2eError && error.code === 'DUPLICATE_MESSAGE';
      if (!previous || repeated) throw error;
      const out = await open(previous);
      this.set(recordKey.previousSession(remote), out.session);
      return out.plaintext;
    }
  }

  /** Acepta la nueva identidad de un contacto tras avisar al usuario. La sesión vieja se tira. */
  async trustIdentity(remote: E2eAddress, identityKey: B64): Promise<Op<null>> {
    return this.track(async () => {
      this.set(recordKey.identity(remote), identityKey);
      this.remove(recordKey.session(remote));
      this.remove(recordKey.previousSession(remote));
      return null;
    });
  }

  async safetyNumber(remoteName: string, remoteIdentityKey: B64): Promise<SafetyNumber> {
    return this.call<SafetyNumber>(
      'safety.number',
      this.safetyInput(remoteName, remoteIdentityKey),
    );
  }

  /** Compara el QR escaneado del contacto con el nuestro. */
  async matchesScanned(remoteName: string, remoteIdentityKey: B64, scanned: B64): Promise<boolean> {
    const out = await this.call<{ matches: boolean }>('safety.matches', {
      ...this.safetyInput(remoteName, remoteIdentityKey),
      scanned,
    });
    return out.matches;
  }

  private safetyInput(remoteName: string, remoteIdentityKey: B64) {
    const { identity, address } = this.requireState();
    return {
      localName: address.name,
      localIdentity: identity.identityKey,
      remoteName,
      remoteIdentity: remoteIdentityKey,
    };
  }

  private async matches(session: string, envelope: Envelope): Promise<boolean> {
    const out = await this.call<{ matches: boolean }>('session.matches', {
      session,
      type: envelope.type,
      body: envelope.body,
    });
    return out.matches;
  }

  private assertTrusted(remote: E2eAddress, identityKey: B64) {
    const pinned = this.get(recordKey.identity(remote));
    if (pinned !== null && pinned !== identityKey) throw new E2eError('UNTRUSTED_IDENTITY');
  }

  /** Las operaciones se aplican en memoria solo si terminan bien; si fallan, no cambia nada. */
  private async track<T>(run: () => Promise<T>): Promise<Op<T>> {
    this.changes = {};
    this.previous = {};
    try {
      const result = await run();
      return { result, changes: this.changes, previous: this.previous };
    } catch (error) {
      this.restore(this.previous);
      throw error;
    } finally {
      this.changes = {};
      this.previous = {};
    }
  }

  /**
   * Deshace en memoria una operación cuyos cambios no se han podido guardar (EST-81): solo las
   * claves que tocó, para que memoria y disco sigan diciendo lo mismo.
   */
  restore(previous: RecordChanges): void {
    if (!this.state) return;
    const { records } = this.state;
    for (const [key, value] of Object.entries(previous)) {
      if (value === null) delete records[key];
      else records[key] = value;
    }
  }

  /** Apunta lo que había en una clave la primera vez que la operación en curso la toca. */
  private remember(key: string) {
    if (!(key in this.previous)) this.previous[key] = this.get(key);
  }

  private async call<T>(method: string, input: object): Promise<T> {
    try {
      return JSON.parse(await this.core(method, JSON.stringify(input))) as T;
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'DUPLICATE_MESSAGE') throw new E2eError('DUPLICATE_MESSAGE');
      if (error instanceof E2eError) throw error;
      throw new E2eError('INVALID_MESSAGE');
    }
  }

  private account(): string {
    const account = this.get(recordKey.account);
    if (!account) throw new Error('Motor de mensajería sin cuenta');
    return account;
  }

  private get(key: string): string | null {
    return this.requireState().records[key] ?? null;
  }
  private set(key: string, value: string) {
    this.remember(key);
    this.requireState().records[key] = value;
    this.changes[key] = value;
  }
  private remove(key: string) {
    this.remember(key);
    delete this.requireState().records[key];
    this.changes[key] = null;
  }
  private requireState(): EngineState {
    if (!this.state) throw new Error('Motor de mensajería sin abrir');
    return this.state;
  }
}

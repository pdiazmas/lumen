/**
 * Interfaz común del protocolo Signal (MSG-01, SEC-17). La implementan:
 * - `NodeSignalEngine` (este paquete), sobre libsignal para Node: pruebas y herramientas.
 * - El módulo nativo `lumen-signal` de la app, sobre libsignal para Swift y Kotlin.
 *
 * El motor guarda su estado en memoria y cada operación devuelve los registros que han cambiado,
 * para que quien lo usa los persista cifrados (en la app, en la base de datos local con SQLCipher).
 * Así los dos motores se comportan igual y el estado nunca sale del dispositivo.
 * Este archivo no importa libsignal: se puede usar desde la app.
 */

/** Bytes en base64 estándar: así cruzan el puente nativo sin copias raras. */
export type B64 = string;

export interface LocalIdentity {
  registrationId: number;
  /** Clave pública de identidad: la que se publica y la que compara el número de seguridad. */
  publicKey: B64;
  /** Par de claves de identidad serializado. Solo vive en el dispositivo. */
  identityKeyPair: B64;
}

export interface SignalAddress {
  /** Id de la cuenta. */
  name: string;
  deviceId: number;
}

export interface EngineState {
  identity: LocalIdentity;
  address: SignalAddress;
  /** Registros guardados por clave (ver `recordKey`). */
  records: Record<string, B64>;
}

/** Cambios de una operación: un valor nuevo o `null` para borrar. */
export type RecordChanges = Record<string, B64 | null>;

export interface Op<T> {
  result: T;
  changes: RecordChanges;
}

export interface PreKeyPublic {
  keyId: number;
  publicKey: B64;
}

export interface SignedPreKeyPublic extends PreKeyPublic {
  signature: B64;
}

/** Lo que publica un dispositivo para que otros abran sesión con él (X3DH + PQXDH). */
export interface DeviceBundle {
  deviceId: number;
  registrationId: number;
  identityKey: B64;
  signedPreKey: SignedPreKeyPublic;
  kyberPreKey: SignedPreKeyPublic;
  /** Prekey de un solo uso; puede faltar si se han agotado. */
  preKey?: PreKeyPublic;
}

export interface Envelope {
  type: 'prekey' | 'whisper';
  body: B64;
}

export interface SafetyNumber {
  /** 60 cifras para comparar a la vista. */
  displayable: string;
  /** Contenido del código QR. */
  scannable: B64;
}

/** Errores que la app distingue por su código. */
export type SignalErrorCode = 'UNTRUSTED_IDENTITY' | 'DUPLICATE_MESSAGE' | 'INVALID_MESSAGE';

export class SignalError extends Error {
  constructor(
    readonly code: SignalErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'SignalError';
  }
}

export interface SignalEngine {
  createIdentity(): Promise<LocalIdentity>;
  /** Carga el estado de un dispositivo. Las operaciones siguientes actúan sobre él. */
  open(state: EngineState): Promise<void>;
  generatePreKeys(startId: number, count: number): Promise<Op<PreKeyPublic[]>>;
  generateSignedPreKey(keyId: number): Promise<Op<SignedPreKeyPublic>>;
  /** Prekeys poscuánticas. La de último recurso no se borra al usarse. */
  generateKyberPreKeys(
    startId: number,
    count: number,
    lastResort: boolean,
  ): Promise<Op<SignedPreKeyPublic[]>>;
  hasSession(remote: SignalAddress): Promise<boolean>;
  processBundle(remote: SignalAddress, bundle: DeviceBundle): Promise<Op<null>>;
  encrypt(remote: SignalAddress, plaintext: B64): Promise<Op<Envelope>>;
  decrypt(remote: SignalAddress, envelope: Envelope): Promise<Op<B64>>;
  /** Acepta la nueva identidad de un contacto tras avisar al usuario. */
  trustIdentity(remote: SignalAddress, identityKey: B64): Promise<Op<null>>;
  safetyNumber(remoteName: string, remoteIdentityKey: B64): Promise<SafetyNumber>;
  /** Compara el QR escaneado del contacto con el nuestro. */
  matchesScanned(remoteName: string, remoteIdentityKey: B64, scanned: B64): Promise<boolean>;
}

/** Claves de los registros persistidos. */
export const recordKey = {
  session: (a: SignalAddress) => `session:${a.name}.${a.deviceId}`,
  identity: (a: SignalAddress) => `identity:${a.name}.${a.deviceId}`,
  preKey: (id: number) => `prekey:${id}`,
  signedPreKey: (id: number) => `signed:${id}`,
  kyberPreKey: (id: number) => `kyber:${id}`,
  lastResortKyber: (id: number) => `kyberlr:${id}`,
  /** Base usada con una prekey de último recurso: evita que se repita un mensaje inicial. */
  usedBase: (kyberId: number, signedId: number, baseKey: B64) =>
    `kyberbase:${kyberId}:${signedId}:${baseKey}`,
};

/** Iteraciones y versión del número de seguridad, las mismas que usa Signal. */
export const SAFETY_NUMBER_ITERATIONS = 5200;
export const SAFETY_NUMBER_VERSION = 2;

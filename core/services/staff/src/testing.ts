/** Utilidades de prueba: personal sobre PGlite y una llave de seguridad virtual. */
import { PGlite } from '@electric-sql/pglite';
import { generateKey, initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { deriveStaffKeys, type StaffContext } from './context';
import { createStaff, STAFF_MIGRATIONS } from './index';
import * as schema from './schema';

export const TEST_ORIGIN = 'http://localhost:3001';
const RP_ID = 'localhost';
const { subtle } = globalThis.crypto;
const encoder = new TextEncoder();
type WebCryptoKey = InstanceType<typeof CryptoKey>;

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));
const sha256 = async (data: Uint8Array) => new Uint8Array(await subtle.digest('SHA-256', data));
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

/** CBOR mínimo: textos, bytes, enteros pequeños y mapas (lo que usa WebAuthn). */
function cbor(value: unknown): Uint8Array {
  const head = (major: number, length: number) =>
    length < 24
      ? Uint8Array.of((major << 5) | length)
      : length < 256
        ? Uint8Array.of((major << 5) | 24, length)
        : Uint8Array.of((major << 5) | 25, length >> 8, length & 255);
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const bytes = encoder.encode(value);
    return concat(head(3, bytes.length), bytes);
  }
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  const entries = value instanceof Map ? [...value] : Object.entries(value as object);
  return concat(head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)]));
}

/** Firma ECDSA de WebCrypto (r‖s) a DER, como la envían las llaves. */
function toDer(raw: Uint8Array): Uint8Array {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    const trimmed = bytes.slice(i);
    const padded = trimmed[0]! & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed;
    return concat(Uint8Array.of(0x02, padded.length), padded);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

const FLAGS = { up: 0x01, uv: 0x04, backupEligible: 0x08, backedUp: 0x10, attested: 0x40 };

/**
 * Llave FIDO2 de software para las pruebas. `synced` simula una passkey copiada en la nube, que
 * el panel tiene que rechazar.
 */
export class VirtualSecurityKey {
  private keys?: { privateKey: WebCryptoKey; publicKey: WebCryptoKey };
  private counter = 0;
  readonly credentialId = globalThis.crypto.getRandomValues(new Uint8Array(16));

  constructor(private readonly options: { synced?: boolean; origin?: string } = {}) {}

  get id() {
    return b64url(this.credentialId);
  }

  async register(options: Record<string, unknown>) {
    this.keys = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
      'verify',
    ]);
    const raw = new Uint8Array(await subtle.exportKey('raw', this.keys.publicKey));
    const cose = cbor(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, raw.slice(1, 33)],
        [-3, raw.slice(33)],
      ]),
    );
    const attested = concat(
      new Uint8Array(16),
      Uint8Array.of(0, this.credentialId.length),
      this.credentialId,
      cose,
    );
    const authData = concat(await this.authData(FLAGS.attested), attested);
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      authenticatorAttachment: 'cross-platform',
      response: {
        clientDataJSON: b64url(this.clientData('webauthn.create', options)),
        attestationObject: b64url(cbor({ fmt: 'none', attStmt: {}, authData })),
        transports: ['usb'],
      },
    };
  }

  async sign(options: Record<string, unknown>) {
    const authData = await this.authData(0);
    const clientData = this.clientData('webauthn.get', options);
    const signed = concat(authData, await sha256(clientData));
    const raw = await subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      this.keys!.privateKey,
      signed,
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      authenticatorAttachment: 'cross-platform',
      response: {
        clientDataJSON: b64url(clientData),
        authenticatorData: b64url(authData),
        signature: b64url(toDer(new Uint8Array(raw))),
      },
    };
  }

  private clientData(type: string, options: Record<string, unknown>) {
    const origin = this.options.origin ?? TEST_ORIGIN;
    return encoder.encode(JSON.stringify({ type, challenge: options.challenge, origin }));
  }

  private async authData(extra: number) {
    const sync = this.options.synced ? FLAGS.backupEligible | FLAGS.backedUp : 0;
    this.counter++;
    return concat(
      await sha256(encoder.encode(RP_ID)),
      Uint8Array.of(FLAGS.up | FLAGS.uv | sync | extra),
      be32(this.counter),
    );
  }
}

const clients: PGlite[] = [];

/** Cierra las bases de datos de prueba abiertas (para `afterEach`). */
export const closeTestStaff = () => Promise.all(clients.splice(0).map((c) => c.close()));

export async function createTestStaff({
  master,
  ...options
}: { dualControl?: boolean; master?: Uint8Array } = {}) {
  await initCrypto();
  const client = new PGlite();
  clients.push(client);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: STAFF_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const ctx: StaffContext = {
    db,
    clock,
    keys: deriveStaffKeys(master ?? generateKey()),
    webauthn: { rpId: RP_ID, rpName: 'LUMEN interno', origins: [TEST_ORIGIN] },
    ...options,
  };
  /** El mismo personal como lo vería el servidor recién arrancado. */
  const restart = () => createStaff(ctx);
  return { staff: restart(), restart, clock, db, client };
}

type TestStaff = Awaited<ReturnType<typeof createTestStaff>>['staff'];

/** Da de alta a alguien con su llave y abre su sesión. */
export async function enrollMember(
  staff: TestStaff,
  invite: string,
  key = new VirtualSecurityKey(),
) {
  const { challengeId, options } = await staff.keys.enrollOptions(invite);
  const memberId = await staff.keys.enroll(invite, challengeId, await key.register(options));
  const login = await staff.keys.loginOptions();
  await staff.keys.verifyLogin(login.challengeId, await key.sign(login.options));
  const { token } = await staff.sessions.open(memberId);
  const principal = (await staff.sessions.authenticate(token))!;
  return { memberId, key, token, principal };
}

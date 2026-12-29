/** Utilidades de prueba: identidad sobre PGlite en memoria, buzón y reloj falsos. Nunca en producción. */
import type { IdentityContext } from './context';
import { PGlite } from '@electric-sql/pglite';
import {
  CURRENT_TERMS_VERSION,
  FakeStoreBilling,
  type DeviceInfo,
  type MessageSender,
} from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  createIdentity,
  deriveIdentityKeys,
  FakeIdentityVerifier,
  IDENTITY_MIGRATIONS,
  type IdentityDb,
} from './index';
import * as schema from './schema';

/** Buzón falso: guarda los mensajes en memoria para leer los códigos en las pruebas. */
export class MemorySender implements MessageSender {
  readonly channels = ['sms', 'email'] as const;
  readonly sent: { address: string; template: string; vars: Record<string, string> }[] = [];
  async send(to: { address: string }, template: string, vars: Record<string, string>) {
    this.sent.push({ address: to.address, template, vars });
  }
  lastCode(): string {
    return this.sent.at(-1)!.vars.code!;
  }
}

export class TestClock {
  constructor(private current = new Date('2026-12-20T10:00:00Z')) {}
  now = () => new Date(this.current);
  advance(seconds: number) {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export async function setupIdentity(change: Partial<IdentityContext> = {}) {
  await initCrypto();
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: IDENTITY_MIGRATIONS });
  const sender = new MemorySender();
  const clock = new TestClock();
  const verifier = new FakeIdentityVerifier();
  const identity = await createIdentity({
    db: db as unknown as IdentityDb,
    keys: deriveIdentityKeys(generateKey()),
    clock,
    sender,
    verifier,
    recoveryOpen: true,
    webauthn: { rpId: 'localhost', rpName: 'LUMEN', origins: ['http://localhost:8081'] },
    billing: new FakeStoreBilling(),
    ...change,
  });
  return { identity, sender, clock, verifier, close: () => client.close() };
}

export const DEVICE: DeviceInfo = { name: 'iPhone de Marta', platform: 'ios' };
export const PHONE = { channel: 'phone', destination: '+34612345678' } as const;

/** Da de alta una cuenta con código y devuelve la sesión abierta. */
export async function signUp(
  env: Awaited<ReturnType<typeof setupIdentity>>,
  device = DEVICE,
  phone: string = PHONE.destination,
) {
  const { challengeId } = await env.identity.otp.start({
    contact: { ...PHONE, destination: phone },
    termsVersion: CURRENT_TERMS_VERSION,
    adultConfirmed: true,
  });
  const result = await env.identity.access.verifyCode({
    challengeId,
    code: env.sender.lastCode(),
    device,
  });
  if (result.status !== 'authenticated') throw new Error('se esperaba sesión');
  return result;
}

/** Utilidades de prueba: mensajería sobre PGlite en memoria con una identidad simulada. */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  createMessaging,
  MemoryBlobStore,
  MESSAGING_MIGRATIONS,
  type CallMedia,
  type DeliveryNotifier,
  type IdentityPort,
  type MessagingDb,
} from './index';
import * as schema from './schema';

/** Identidad simulada: cuentas, sesiones y bloqueos en memoria. */
export class FakeIdentity implements IdentityPort {
  readonly sessions = new Map<string, Set<string>>();
  readonly frozen = new Set<string>();
  readonly blocks = new Set<string>();

  openSession(accountId: string, sessionId: string) {
    const set = this.sessions.get(accountId) ?? new Set<string>();
    set.add(sessionId);
    this.sessions.set(accountId, set);
    return { accountId, sessionId };
  }
  closeSession(accountId: string, sessionId: string) {
    this.sessions.get(accountId)?.delete(sessionId);
  }
  block(a: string, b: string) {
    this.blocks.add(`${a}:${b}`);
  }
  async isActive(accountId: string) {
    return this.sessions.has(accountId) && !this.frozen.has(accountId);
  }
  async isBlockedBetween(a: string, b: string) {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
  async openSessionIds(accountId: string) {
    return [...(this.sessions.get(accountId) ?? [])];
  }
}

/** Servidor de llamadas simulado: el pase dice para qué sala y quién es. */
export class FakeCallMedia implements CallMedia {
  readonly url = 'wss://llamadas.test';
  async joinToken(room: string, accountId: string) {
    return `${room}:${accountId}`;
  }
}

export class RecordingNotifier implements DeliveryNotifier {
  readonly calls: string[] = [];
  /** Las sesiones a las que se avisaría con la app cerrada. */
  readonly alerts: string[] = [];
  notify(accountId: string, deviceId: number, sessionId?: string) {
    this.calls.push(`${accountId}.${deviceId}`);
    if (sessionId) this.alerts.push(sessionId);
  }
}

/** Mensajería sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). */
export async function createTestMessaging(
  identity: IdentityPort,
  notifier: DeliveryNotifier = new RecordingNotifier(),
) {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MESSAGING_MIGRATIONS });
  const blobs = new MemoryBlobStore();
  const media = new FakeCallMedia();
  /** Reloj que las pruebas pueden adelantar (caducidades). */
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const ctx = { db: db as unknown as MessagingDb, identity, notifier, blobs, media, clock };
  const messaging = createMessaging(ctx);
  return { messaging, ctx, notifier, blobs, media, clock, close: () => client.close() };
}

export async function setupMessaging() {
  const identity = new FakeIdentity();
  const notifier = new RecordingNotifier();
  return { ...(await createTestMessaging(identity, notifier)), identity, notifier };
}

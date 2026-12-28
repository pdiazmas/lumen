/** Utilidades de prueba: Trabajo sobre PGlite en memoria con las empresas de prueba. */
import { PGlite } from '@electric-sql/pglite';
import { initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  TRABAJO_MIGRATIONS,
  createTrabajo,
  type IdentityPort,
  type WalletPort,
  type TrabajoDb,
} from './index';
import * as schema from './schema';

/** Identidad de prueba: todo el mundo está verificado salvo quien se apunte en `unverified`. */
export function fakeIdentity() {
  const unverified = new Set<string>();
  const withoutPasskey = new Set<string>();
  /** Cuentas congeladas o con una medida de moderación. */
  const inactive = new Set<string>();
  /** De ellas, las que tienen una medida de moderación. */
  const restricted = new Set<string>();
  /** Nombre de usuario → cuenta, para sumar gente al equipo de una empresa. */
  const usernames = new Map<string, string>();
  /** Parejas de cuentas con bloqueo entre ellas, escritas `a|b`. */
  const blocked = new Set<string>();
  return {
    unverified,
    withoutPasskey,
    inactive,
    restricted,
    restrictedAmong: async (ids: string[]) => new Set(ids.filter((id) => restricted.has(id))),
    activeAmong: async (ids: string[]) =>
      new Set(ids.filter((id) => !inactive.has(id) && !restricted.has(id))),
    isVerified: async (id: string) => !unverified.has(id),
    hasPasskey: async (id: string) => !withoutPasskey.has(id),
    accountByUsername: async (username: string) => usernames.get(username) ?? null,
    isBlockedBetween: async (a: string, b: string) =>
      blocked.has(`${a}|${b}`) || blocked.has(`${b}|${a}`),
    blockedAmong: async (id: string, others: string[]) =>
      new Set(others.filter((o) => blocked.has(`${id}|${o}`) || blocked.has(`${o}|${id}`))),
    blocked,
    usernames,
  };
}

/** Una base vacía con las migraciones aplicadas; `clear` la deja otra vez como nueva. */
export async function testDatabase() {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: TRABAJO_MIGRATIONS });
  const { rows } = await client.query<{ name: string }>(
    `select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'trabajo'`,
  );
  const tables = rows.map(({ name }) => name).join(', ');
  return { client, db, clear: () => client.exec('truncate '.concat(tables, ' cascade')) };
}

export async function createTestTrabajo(
  identity: IdentityPort = fakeIdentity(),
  wallet?: WalletPort,
  database?: Awaited<ReturnType<typeof testDatabase>>,
) {
  await initCrypto();
  const { client, db } = database ?? (await testDatabase());
  const clock = {
    base: new Date('2026-12-21T13:00:00+01:00').getTime(),
    offsetMs: 0,
    now: () => new Date(clock.base + clock.offsetMs),
  };
  const trabajo = createTrabajo({ db: db as unknown as TrabajoDb, identity, wallet, clock });
  await trabajo.seedDemo();
  return { trabajo, clock, client, close: () => client.close() };
}

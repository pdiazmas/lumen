/** Utilidades de prueba: la Cartera sobre PGlite en memoria con el banco simulado. */
import { PGlite } from '@electric-sql/pglite';
import type { PublicProfile } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  createWallet,
  SandboxBank,
  WALLET_MIGRATIONS,
  type IdentityPort,
  type WalletDb,
} from './index';
import * as schema from './schema';

/** Identidad simulada: cuentas y bloqueos en memoria. */
export class FakeIdentity implements IdentityPort {
  readonly accounts = new Map<string, PublicProfile>();
  readonly blocks = new Set<string>();
  /** Cuentas cerradas por moderación. */
  readonly closed = new Set<string>();
  /** Cuentas con una medida: las demás no las ven. */
  readonly restricted = new Set<string>();
  /** Cerradas por estafa, con el dinero retenido. */
  readonly held = new Set<string>();

  add(accountId: string, username: string, verified = true) {
    this.accounts.set(accountId, { accountId, username, displayName: null, verified });
  }
  remove(accountId: string) {
    this.accounts.delete(accountId);
  }
  block(a: string, b: string) {
    this.blocks.add(`${a}:${b}`);
  }
  async profiles(ids: string[]) {
    return ids.flatMap((id) =>
      this.restricted.has(id) || this.closed.has(id) ? [] : (this.accounts.get(id) ?? []),
    );
  }
  async standing(id: string) {
    const own = this.accounts.get(id);
    return {
      name: own?.displayName ?? own?.username ?? '',
      verified: own?.verified ?? false,
      restricted: this.restricted.has(id) || this.closed.has(id),
      fundsHeld: this.held.has(id),
    };
  }
  async isOpen(accountId: string) {
    return this.accounts.has(accountId) && !this.closed.has(accountId);
  }
  async isBlockedBetween(a: string, b: string) {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
  async search(viewerId: string, query: string) {
    const prefix = query.replace(/^@/, '');
    const visible = await Promise.all(
      [...this.accounts.values()].map(async (p) =>
        p.username.startsWith(prefix) &&
        p.accountId !== viewerId &&
        !(await this.isBlockedBetween(viewerId, p.accountId))
          ? p
          : null,
      ),
    );
    return visible.flatMap((p) => p ?? []);
  }
}

/** Una base con las migraciones ya pasadas: copiarla cuesta diez veces menos que montarla otra vez. */
let migrated: Promise<File | Blob> | undefined;
const migratedDatabase = () =>
  (migrated ??= (async () => {
    const client = new PGlite();
    await migrate(drizzle({ client }), { migrationsFolder: WALLET_MIGRATIONS });
    const copy = await client.dumpDataDir('none');
    await client.close();
    return copy;
  })());

/** La Cartera sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). */
export async function createTestWallet(identity: IdentityPort) {
  await initCrypto();
  const client = new PGlite({ loadDataDir: await migratedDatabase() });
  const db = drizzle({ client, schema });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  /** Lo que debe cada persona por turnos ya hechos. */
  const wages = new Map<string, number>();
  const wallet = createWallet({
    db: db as unknown as WalletDb,
    identity,
    bank: new SandboxBank(),
    clock,
    owedWages: async (id) => wages.get(id) ?? 0,
  });
  return { wallet, wages, clock, client, close: () => client.close() };
}

export async function setupWallet() {
  const identity = new FakeIdentity();
  return { ...(await createTestWallet(identity)), identity };
}

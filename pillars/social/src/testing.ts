/** Utilidades de prueba: Social sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import type { PublicProfile } from '@lumen/contracts';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createSocial, SOCIAL_MIGRATIONS, type IdentityPort, type SocialDb } from './index';
import * as schema from './schema';

/** Identidad simulada: cuentas y bloqueos en memoria. */
export class FakeIdentity implements IdentityPort {
  readonly accounts = new Map<string, PublicProfile>();
  readonly frozen = new Set<string>();
  readonly blocks = new Set<string>();

  add(accountId: string, username: string, displayName: string | null = null, verified = false) {
    this.accounts.set(accountId, { accountId, username, displayName, verified });
  }
  block(a: string, b: string) {
    this.blocks.add(`${a}:${b}`);
  }
  async profiles(ids: string[]) {
    return ids.flatMap((id) => (this.frozen.has(id) ? [] : (this.accounts.get(id) ?? [])));
  }
  async byUsername(username: string) {
    const found = [...this.accounts.values()].find((p) => p.username === username);
    return found && !this.frozen.has(found.accountId) ? found : null;
  }
  async isBlockedBetween(a: string, b: string) {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
  async setDisplayName(accountId: string, displayName: string | null) {
    const account = this.accounts.get(accountId);
    if (account) this.accounts.set(accountId, { ...account, displayName });
  }
}

/** Social sobre PGlite con la identidad que se le pase (real en las pruebas del servidor). */
export async function createTestSocial(identity: IdentityPort) {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: SOCIAL_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const social = createSocial({ db: db as unknown as SocialDb, identity, clock });
  return { social, clock, close: () => client.close() };
}

export async function setupSocial() {
  const identity = new FakeIdentity();
  return { ...(await createTestSocial(identity)), identity };
}

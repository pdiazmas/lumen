/** Utilidades de prueba: moderación sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import { initCrypto } from '@lumen/crypto';
import type { CaseEvidence, ModerationEnforcer, ModerationTarget } from '@lumen/contracts';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { RuleClassifier } from './classifier';
import type { AccountModeration, ModerationContext } from './context';
import { createModeration, MODERATION_MIGRATIONS } from './index';
import * as schema from './schema';

/** Cuentas restringidas o cerradas, en memoria. */
export class FakeAccounts implements AccountModeration {
  readonly state = new Map<string, 'restringida' | 'cerrada'>();
  async restrict(accountId: string) {
    this.state.set(accountId, 'restringida');
  }
  async close(accountId: string) {
    this.state.set(accountId, 'cerrada');
  }
  async reinstate(accountId: string) {
    this.state.delete(accountId);
  }
}

/** Pilar simulado: recuerda lo retirado y enseña un texto fijo como prueba. */
export class FakeEnforcer implements ModerationEnforcer {
  readonly removed = new Set<string>();
  async remove(_target: ModerationTarget, targetId: string) {
    this.removed.add(targetId);
  }
  async restore(_target: ModerationTarget, targetId: string) {
    this.removed.delete(targetId);
  }
  async evidence(_t: ModerationTarget, _id: string, sourceIds: string[]): Promise<CaseEvidence> {
    return { text: `pruebas de ${sourceIds.length} denuncias`, mediaIds: [], messages: [] };
  }
}

const clients: PGlite[] = [];

/** Cierra las bases de datos de prueba abiertas (para `afterEach`). */
export const closeTestModeration = () => Promise.all(clients.splice(0).map((c) => c.close()));

export async function createTestModeration(overrides: Partial<ModerationContext> = {}) {
  await initCrypto();
  const client = new PGlite();
  clients.push(client);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MODERATION_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  const accounts = new FakeAccounts();
  const social = new FakeEnforcer();
  const ctx: ModerationContext = {
    db,
    clock,
    classifier: new RuleClassifier(),
    accounts,
    enforcers: { social },
    ...overrides,
  };
  return { moderation: createModeration(ctx), clock, accounts, social, db };
}

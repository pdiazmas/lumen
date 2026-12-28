/** Utilidades de prueba: moderación sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import { initCrypto } from '@lumen/crypto';
import type {
  CaseEvidence,
  MessageSender,
  ModerationEnforcer,
  ModerationTarget,
} from '@lumen/contracts';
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
  /** Cerradas por un caso de estafa. */
  readonly fraud = new Set<string>();
  async close(accountId: string, fraud: boolean) {
    if (fraud) this.fraud.add(accountId);
    this.state.set(accountId, 'cerrada');
  }
  async reinstate(accountId: string) {
    this.state.delete(accountId);
  }
}

/** Pilar simulado: recuerda lo retirado y enseña un texto fijo como prueba. */
export class FakeEnforcer implements ModerationEnforcer {
  readonly removed = new Set<string>();
  readonly owners = new Map<string, string>();
  async remove(_target: ModerationTarget, targetId: string) {
    this.removed.add(targetId);
  }
  async restore(_target: ModerationTarget, targetId: string) {
    this.removed.delete(targetId);
  }
  async ownerOf(_target: ModerationTarget, targetId: string) {
    const accountId = this.owners.get(targetId);
    return accountId ? { accountId } : null;
  }
  async evidence(_t: ModerationTarget, _id: string, sourceIds: string[]): Promise<CaseEvidence> {
    return {
      text: `pruebas de ${sourceIds.length} denuncias`,
      mediaIds: [],
      messages: [],
      told: [],
    };
  }
}

/** Correos enviados, en memoria. */
export class FakeSender implements MessageSender {
  readonly channels = ['email'] as const;
  readonly sent: { address: string; template: string; vars: Record<string, string> }[] = [];
  async send(...[{ address }, template, vars]: Parameters<MessageSender['send']>) {
    this.sent.push({ address, template, vars });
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
  const sender = new FakeSender();
  const ctx: ModerationContext = {
    db,
    clock,
    classifier: new RuleClassifier(),
    accounts,
    accountByUsername: async () => null,
    sender,
    enforcers: { social },
    ...overrides,
  };
  return { moderation: createModeration(ctx), clock, accounts, social, sender, db };
}

/** Utilidades de prueba: soporte sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import type { MessageSender } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createSupport, SUPPORT_MIGRATIONS } from './index';
import * as schema from './schema';

const clients: PGlite[] = [];

/** Cierra las bases de datos de prueba abiertas (para `afterEach`). */
export const closeTestSupport = () => Promise.all(clients.splice(0).map((c) => c.close()));

/** `sender`: el buzón de la identidad cuando se prueban juntas; si no, no sale nada. */
export async function createTestSupport(
  sender: Pick<MessageSender, 'send'> = { send: async () => {} },
) {
  await initCrypto();
  const client = new PGlite();
  clients.push(client);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: SUPPORT_MIGRATIONS });
  const clock = { offsetMs: 0, now: () => new Date(Date.now() + clock.offsetMs) };
  return { support: createSupport({ db, clock, sender }), clock };
}

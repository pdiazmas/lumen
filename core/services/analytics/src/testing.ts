/** Utilidades de prueba: analítica sobre PGlite en memoria. */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { ANALYTICS_MIGRATIONS, createAnalytics } from './index';
import * as schema from './schema';

export async function createTestAnalytics() {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: ANALYTICS_MIGRATIONS });
  let today = new Date('2026-12-21T10:00:00Z');
  const clock = { now: () => today };
  return {
    analytics: createAnalytics({ db, clock }),
    /** Mueve el reloj unos días hacia delante. */
    advanceDays: (days: number) => {
      today = new Date(today.getTime() + days * 86_400_000);
    },
    close: () => client.close(),
  };
}

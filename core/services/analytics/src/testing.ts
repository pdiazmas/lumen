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
  const clock = { now: () => new Date('2026-12-21T10:00:00Z') };
  return { analytics: createAnalytics({ db, clock }), close: () => client.close() };
}

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

/**
 * Conecta con la base de datos de un módulo, cada uno con la suya (NFR-08), y aplica sus
 * migraciones antes de arrancar.
 */
export async function openDatabase<S extends Record<string, unknown>>(
  url: string,
  schema: S,
  migrationsFolder: string,
) {
  const pool = new Pool({ connectionString: url, max: 10 });
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder });
  return { db, close: () => pool.end() };
}

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { Logger } from '@nestjs/common';

const logger = new Logger('Base de datos');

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
  // Una base gestionada corta las conexiones en reposo al dormirse: el pool abre otra en la siguiente
  // consulta. Sin este aviso, ese corte tumbaría el servidor.
  pool.on('error', (error) => logger.warn({ err: error }, 'Conexión en reposo cortada'));
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder });
  return { db, close: () => pool.end() };
}

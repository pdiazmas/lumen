import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';
import { Logger } from '@nestjs/common';

const logger = new Logger('Base de datos');

/** PostgreSQL responde esto al conectar con una base que no existe. */
const MISSING_DATABASE = '3D000';

/**
 * Crea la base de un módulo nuevo la primera vez, para que añadir un pilar no exija entrar en el
 * servidor de datos. Solo las nuestras: con otro nombre, falla como siempre.
 */
async function ensureDatabase(connectionString: string): Promise<void> {
  const client = new Client({ connectionString });
  const missing = await client.connect().then(
    () => false,
    (error: { code?: string }) => {
      if (error.code === MISSING_DATABASE) return true;
      throw error;
    },
  );
  if (!missing) return client.end();
  const admin = new URL(connectionString);
  const name = admin.pathname.slice(1);
  if (!/^lumen_[a-z]+$/.test(name)) throw new Error('La base de datos indicada no existe');
  admin.pathname = '/postgres';
  const maintenance = new Client({ connectionString: admin.href });
  await maintenance.connect();
  try {
    // CREATE DATABASE no admite parámetros: la orden la escribe PostgreSQL, con el nombre escapado.
    const { rows } = await maintenance.query<{ statement: string }>(
      "SELECT format('CREATE DATABASE %I', $1::text) AS statement",
      [name],
    );
    await maintenance.query(rows[0]!.statement);
    logger.log(`Base ${name} creada`);
  } finally {
    await maintenance.end();
  }
}

/**
 * Conecta con la base de datos de un módulo, cada uno con la suya (NFR-08), y aplica sus
 * migraciones antes de arrancar.
 */
export async function openDatabase<S extends Record<string, unknown>>(
  url: string,
  schema: S,
  migrationsFolder: string,
) {
  await ensureDatabase(url);
  const pool = new Pool({ connectionString: url, max: 10 });
  // Una base gestionada corta las conexiones en reposo al dormirse: el pool abre otra en la siguiente
  // consulta. Sin este aviso, ese corte tumbaría el servidor.
  pool.on('error', (error) => logger.warn({ err: error }, 'Conexión en reposo cortada'));
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder });
  return { db, close: () => pool.end() };
}

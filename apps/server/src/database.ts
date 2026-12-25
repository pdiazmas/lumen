import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';
import { Logger } from '@nestjs/common';
import { safeError } from './security/logging';

const logger = new Logger('Base de datos');

/** PostgreSQL responde esto al conectar con una base que no existe. */
const MISSING_DATABASE = '3D000';
/** Otro proceso ha creado la misma base entre la comprobación y la orden. */
const ALREADY_CREATED = new Set(['42P04', '23505']);
/** Cerrojo con el que un solo proceso a la vez aplica las migraciones de una base. */
const MIGRATION_LOCK = 7_214_001;

/**
 * Límites de cada grupo de conexiones. Hay uno por módulo contra el mismo PostgreSQL: juntos no
 * pueden pasar del máximo del servidor. Y nada espera para siempre: una consulta atascada o una base
 * que no contesta acaba en error, en vez de dejar sin conexiones al módulo entero.
 */
const POOL_LIMITS = {
  max: 8,
  connectionTimeoutMillis: 10_000,
  // Más que los 45 s con los que la app pregunta por avisos: si no, cada vez se abren de nuevo.
  idleTimeoutMillis: 60_000,
  statement_timeout: 15_000,
  idle_in_transaction_session_timeout: 15_000,
};

/**
 * Conecta con la base de un módulo y, si es nueva, la crea antes: añadir un pilar no exige entrar en
 * el servidor de datos. Solo las nuestras: con otro nombre, falla como siempre.
 */
async function connectOrCreate(connectionString: string): Promise<Client> {
  const client = new Client({ connectionString });
  const missing = await client.connect().then(
    () => false,
    (error: { code?: string }) => {
      if (error.code === MISSING_DATABASE) return true;
      throw error;
    },
  );
  if (!missing) return client;
  await createDatabase(connectionString);
  const created = new Client({ connectionString });
  await created.connect();
  return created;
}

async function createDatabase(connectionString: string): Promise<void> {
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
    await maintenance.query(rows[0]!.statement).then(
      () => logger.log(`Base ${name} creada`),
      (error: { code?: string }) => {
        if (!ALREADY_CREATED.has(error.code ?? '')) throw error;
      },
    );
  } finally {
    await maintenance.end();
  }
}

/**
 * Aplica las migraciones que falten, una vez aunque arranquen dos procesos a la vez. Va por su propia
 * conexión, sin los límites de tiempo del grupo: crear un índice puede tardar. Una sola por base: el
 * servidor gratuito se duerme, y cada conexión de más alarga la espera de quien lo despierta (REN-04).
 */
async function applyMigrations(url: string, migrationsFolder: string): Promise<void> {
  const client = await connectOrCreate(url);
  try {
    // La transacción de drizzle continúa esta (PostgreSQL no las anida) y su COMMIT suelta el cerrojo.
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle({ client }), { migrationsFolder });
  } finally {
    await client.end();
  }
}

/**
 * Grupo de conexiones de un módulo. Una base gestionada corta conexiones cuando quiere (al dormirse,
 * al reiniciarse): si nadie escucha el error, Node termina el proceso y caen todos los pilares. El
 * del grupo cubre las que están en reposo; el de cada conexión, las que están en uso.
 */
export function createPool(url: string, limits: Partial<typeof POOL_LIMITS> = {}): Pool {
  const pool = new Pool({ connectionString: url, ...POOL_LIMITS, ...limits });
  const warn = (error: Error) => logger.warn({ error: safeError(error) }, 'Conexión cortada');
  pool.on('error', warn);
  pool.on('connect', (client) => client.on('error', warn));
  return pool;
}

/** Los grupos abiertos, para saber si las bases contestan. */
const pools = new Set<Pool>();

/** ¿Contestan todas las bases en `withinMs`? */
export async function databasesReady(withinMs = 2_000): Promise<boolean> {
  const late = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Sin respuesta')), withinMs).unref();
  });
  const answers = Promise.all([...pools].map((pool) => pool.query('select 1')));
  return Promise.race([answers, late]).then(
    () => true,
    () => false,
  );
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
  await applyMigrations(url, migrationsFolder);
  const pool = createPool(url);
  pools.add(pool);
  const close = async () => {
    pools.delete(pool);
    await pool.end();
  };
  return { db: drizzle({ client: pool, schema }), close };
}

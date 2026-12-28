import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, Pool, type PoolClient } from 'pg';
import { keyedDigest } from '@lumen/crypto';
import { Logger } from '@nestjs/common';
import { Gauge } from '@prometheus-io/client';
import { metricsRegistry } from './observability/metrics';
import { isUnavailable } from './security/errors';
import { safeError } from './security/logging';

const logger = new Logger('Base de datos');

/** PostgreSQL responde esto al conectar con una base que no existe. */
const MISSING_DATABASE = '3D000';
/** Ya no existe, o la acaban de borrar con alguien conectado. */
const DROPPED = new Set([MISSING_DATABASE, '57P01']);
/** Otro proceso ha creado la misma base entre la comprobación y la orden. */
const ALREADY_CREATED = new Set(['42P04', '23505']);
/** Cerrojo con el que un solo proceso a la vez aplica las migraciones de una base. */
const MIGRATION_LOCK = 7_214_001;
/** Lo que contesta PostgreSQL al vencer `lock_timeout`. */
const LOCK_NOT_AVAILABLE = '55P03';
/** Las veces que se insiste al arrancar con una base que corta la conexión. */
const CUT_RETRIES = 3;
/** Lo que dice `pg` cuando vence `query_timeout`: no le pone código. */
const QUERY_TIMEOUT = 'Query read timeout';

/**
 * Límites de cada grupo de conexiones. Hay uno por módulo contra el mismo PostgreSQL: juntos no
 * pueden pasar del máximo del servidor. Y nada espera para siempre: una consulta atascada o una base
 * que no contesta acaba en error, en vez de dejar sin conexiones al módulo entero.
 */
export const POOL_LIMITS = {
  // Con doce módulos caben dos servidores a la vez (un despliegue) en las 100 conexiones de PostgreSQL.
  max: 4,
  connectionTimeoutMillis: 10_000,
  // Más que los 45 s con los que la app pregunta por avisos: si no, cada vez se abren de nuevo.
  idleTimeoutMillis: 60_000,
  statement_timeout: 15_000,
  // Aquel lo cuenta PostgreSQL. Este, el servidor: si quien calla es la red o el intermediario de la
  // base, nadie más corta. Por eso es algo mayor.
  query_timeout: 20_000,
  idle_in_transaction_session_timeout: 15_000,
};

/** Al arrancar, una base que no contesta tiene que acabar en error: sin él, el proceso se queda mudo. */
const connection = (connectionString: string) =>
  new Client({ connectionString, connectionTimeoutMillis: POOL_LIMITS.connectionTimeoutMillis });

/**
 * Conecta con la base de un módulo y, si es nueva, la crea antes: añadir un pilar no exige entrar en
 * el servidor de datos. Solo las nuestras: con otro nombre, falla como siempre.
 */
async function connectOrCreate(connectionString: string): Promise<Client> {
  const client = connection(connectionString);
  const missing = await client.connect().then(
    () => false,
    (error: { code?: string }) => {
      if (error.code === MISSING_DATABASE) return true;
      throw error;
    },
  );
  if (!missing) return client;
  await createDatabase(connectionString);
  const created = connection(connectionString);
  await created.connect();
  return created;
}

/**
 * Las bases que ya ha usado este LUMEN, apuntadas en todas ellas: si un día falta una, no es nueva, y
 * crearla vacía daría cuentas nuevas a quien entrara y taparía la copia buena (SIM-02).
 */
export async function rememberDatabases(): Promise<void> {
  const names = [...pools.values()];
  await Promise.all(
    [...pools.keys()].map(async (pool) => {
      await pool.query(
        'CREATE SCHEMA IF NOT EXISTS server; CREATE TABLE IF NOT EXISTS server.databases (name text PRIMARY KEY)',
      );
      await pool.query(
        'INSERT INTO server.databases SELECT unnest($1::text[]) ON CONFLICT DO NOTHING',
        [names],
      );
    }),
  );
}

/** ¿La recuerda esta base? Si la están borrando en ese momento, ya no recuerda nada. */
async function remembers(url: string, name: string): Promise<boolean> {
  const client = connection(url);
  // Si el corte llega antes que la pregunta, el motivo solo viene aquí: la consulta falla sin código.
  let cut: unknown;
  client.on('error', (error) => (cut ??= error));
  try {
    await client.connect();
    const { rows } = await client.query<{ kept: boolean }>(
      "SELECT to_regclass('server.databases') IS NOT NULL AS kept",
    );
    if (!rows[0]!.kept) return false;
    return !!(await client.query('SELECT FROM server.databases WHERE name = $1', [name])).rowCount;
  } catch (error) {
    if (DROPPED.has(((cut ?? error) as { code?: string }).code ?? '')) return false;
    throw error;
  } finally {
    await client.end();
  }
}

/** ¿La recuerda alguna de las demás? Solo se mira al ir a crearla. */
async function isRemembered(maintenance: Client, admin: URL, name: string): Promise<boolean> {
  const { rows } = await maintenance.query<{ datname: string }>(
    "SELECT datname FROM pg_database WHERE datname ~ '^lumen_[a-z]+$' AND datname <> $1",
    [name],
  );
  for (const { datname } of rows) {
    const url = new URL(admin);
    url.pathname = `/${datname}`;
    if (await remembers(url.href, name)) return true;
  }
  return false;
}

async function createDatabase(connectionString: string): Promise<void> {
  const admin = new URL(connectionString);
  const name = admin.pathname.slice(1);
  if (!/^lumen_[a-z]+$/.test(name)) throw new Error('La base de datos indicada no existe');
  admin.pathname = '/postgres';
  const maintenance = connection(admin.href);
  await maintenance.connect();
  try {
    if (await isRemembered(maintenance, admin, name))
      throw new Error(
        `Falta ${name}, que ya existía: restaura una copia. Si la has borrado a propósito, créala vacía a mano`,
      );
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

/** La clave con la que un módulo cifra lo suyo, y la variable de donde sale. */
export interface MasterKey {
  variable: string;
  value: Uint8Array;
}

/**
 * Con otra clave maestra nada de lo guardado se entiende: quien entrara con su teléfono de siempre
 * recibiría una cuenta nueva y vacía. La base guarda la huella de la suya y, si no coincide, el
 * servidor no arranca (OPE-04).
 */
async function assertSameKey(client: Client, { variable, value }: MasterKey): Promise<void> {
  await client.query(
    'CREATE SCHEMA IF NOT EXISTS server; CREATE TABLE IF NOT EXISTS server.master_key (digest text PRIMARY KEY)',
  );
  const digest = keyedDigest('lumen', value);
  const { rows } = await client.query<{ digest: string }>('SELECT digest FROM server.master_key');
  if (!rows.length) {
    await client.query('INSERT INTO server.master_key VALUES ($1)', [digest]);
  } else if (rows[0]!.digest !== digest) {
    throw new Error(`${variable} no es la clave con la que se guardaron los datos de esta base`);
  }
}

/**
 * Aplica las migraciones que falten, una vez aunque arranquen dos procesos a la vez. Va por su propia
 * conexión, sin los límites de tiempo del grupo: crear un índice puede tardar. Una sola por base: el
 * servidor gratuito se duerme, y cada conexión de más alarga la espera de quien lo despierta (REN-04).
 */
export async function applyMigrations(
  url: string,
  migrationsFolder: string,
  masterKey?: MasterKey,
  waits = { lockMs: 3_000, retryMs: 2_000, tries: 10 },
): Promise<void> {
  // Doce bases por arranque, despertando a la vez: un corte en una no lo echa todo abajo (DOR-04).
  let cuts = CUT_RETRIES;
  for (let left = waits.tries - 1; ; left -= 1) {
    try {
      return await migrateOnce(url, migrationsFolder, waits.lockMs, masterKey);
    } catch (error) {
      const locked = isLocked(error);
      if (!left || !(locked || (cuts > 0 && isUnavailable(error)))) throw error;
      if (!locked) cuts -= 1;
      const reason = locked ? 'Una tabla está en uso' : 'La base no contesta';
      logger.warn({ database: nameOf(url) }, `${reason}: la migración se reintenta`);
      await sleep(waits.retryMs);
    }
  }
}

/** La migración pedía una tabla que otra transacción tiene ocupada. Drizzle la envuelve en `cause`. */
const isLocked = (error: unknown): boolean =>
  error instanceof Error &&
  ((error as { code?: string }).code === LOCK_NOT_AVAILABLE || isLocked(error.cause));

/**
 * Una pasada. Quien espera por una tabla deja esperando detrás a todas las lecturas de esa tabla: por
 * eso se rinde pronto y se vuelve a intentar, en vez de aguardar a que acabe una copia (ACT-08).
 */
async function migrateOnce(
  url: string,
  migrationsFolder: string,
  lockMs: number,
  masterKey?: MasterKey,
): Promise<void> {
  const client = await connectOrCreate(url);
  try {
    // La transacción de drizzle continúa esta (PostgreSQL no las anida) y su COMMIT suelta el cerrojo.
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await client.query("SELECT set_config('lock_timeout', $1, true)", [String(lockMs)]);
    if (masterKey) await assertSameKey(client, masterKey);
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
  const database = nameOf(url);
  const warn = (error: Error) =>
    logger.warn({ error: safeError(error), database }, 'Conexión cortada');
  pool.on('error', warn);
  pool.on('connect', (client) => {
    client.on('error', warn);
    discardWhenStuck(client, pool.options.query_timeout || POOL_LIMITS.query_timeout);
  });
  return pool;
}

const nameOf = (url: string) => new URL(url).pathname.slice(1);

/**
 * Una conexión cuya consulta no ha contestado a tiempo no vuelve al grupo: la siguiente petición
 * esperaría lo mismo. `pool.query` ya la descarta; las transacciones de Drizzle, no, y si falla su
 * `begin` ni siquiera la devuelven, así que ese sitio del grupo se perdería.
 */
function discardWhenStuck(client: PoolClient, graceMs: number): void {
  const query = client.query.bind(client) as (...args: unknown[]) => unknown;
  client.query = ((...args: unknown[]) => {
    const result = query(...args);
    if (result instanceof Promise) {
      result.catch((error: Error) => {
        if (error.message === QUERY_TIMEOUT) void client.end();
      });
    }
    return result;
  }) as typeof client.query;
  client.once('end', () => {
    setTimeout(() => {
      try {
        client.release(true);
      } catch {
        // Lo normal: quien la usaba ya la había devuelto.
      }
    }, graceMs).unref();
  });
}

/** Los grupos abiertos, con el nombre de su base, para saber si contestan. */
const pools = new Map<Pool, string>();

const countsOf = ({ totalCount, idleCount, waitingCount }: Pool) => ({
  open: totalCount,
  idle: idleCount,
  waiting: waitingCount,
});

new Gauge({
  name: 'lumen_db_pool',
  help: 'Conexiones abiertas y libres de cada base, y consultas que esperan una',
  labelNames: ['database', 'state'] as const,
  registers: [metricsRegistry],
  collect() {
    for (const [pool, database] of pools)
      for (const [state, count] of Object.entries(countsOf(pool)))
        this.set({ database, state }, count);
  },
});

/** Hace la misma pregunta a todas las bases; `row` es nulo en la que no contesta en `withinMs`. */
async function askAll(question: string, withinMs = 2_000) {
  const late = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), withinMs).unref();
  });
  return Promise.all(
    [...pools].map(async ([pool, name]) => {
      const answer = pool.query<{ answer: string }>(question).then(
        ({ rows }) => rows[0]!,
        () => null,
      );
      return { name, row: await Promise.race([answer, late]), ...countsOf(pool) };
    }),
  );
}

/** Lo que ocupa cada base; `bytes` es nulo en la que no contesta. */
export async function databaseSizes() {
  const all = await askAll('select pg_database_size(current_database()) as answer');
  return all.map(({ name, row }) => ({ name, bytes: row && Number(row.answer) }));
}

/**
 * ¿Contestan todas las bases a tiempo? Las que no, quedan en el registro con sus conexiones: si hay
 * consultas esperando, la base puede estar bien y lo lento ser nuestro.
 */
export async function databasesReady(withinMs?: number): Promise<boolean> {
  const silent = (await askAll('select 1 as answer', withinMs)).filter(({ row }) => !row);
  const databases = silent.map(({ name, open, idle, waiting }) => ({ name, open, idle, waiting }));
  if (databases.length) logger.error({ databases }, 'Hay bases que no contestan');
  return databases.length === 0;
}

/**
 * Conecta con la base de datos de un módulo, cada uno con la suya (NFR-08), y aplica sus
 * migraciones antes de arrancar.
 */
export async function openDatabase<S extends Record<string, unknown>>(
  url: string,
  schema: S,
  migrationsFolder: string,
  masterKey?: MasterKey,
) {
  await applyMigrations(url, migrationsFolder, masterKey).catch((error: unknown) => {
    logger.error({ database: nameOf(url) }, 'No se ha podido abrir la base');
    throw error;
  });
  const pool = createPool(url);
  pools.set(pool, nameOf(url));
  const close = async () => {
    pools.delete(pool);
    await pool.end();
  };
  return { db: drizzle({ client: pool, schema }), close };
}

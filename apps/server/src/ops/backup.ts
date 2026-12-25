/**
 * Copias de seguridad diarias y su prueba de restauración (NFR-16, SEC-24).
 *
 *   node dist/ops/backup.js copia        → una copia cifrada de cada base en BACKUP_DIR/AAAA-MM-DD/
 *   node dist/ops/backup.js comprobar    → restaura la última copia en bases temporales y compara
 *   node dist/ops/backup.js restaurar AAAA-MM-DD → vuelve a la copia de ese día (servidor parado)
 *
 * Al copiar se guarda la huella de cada base, tomada de la misma instantánea que el volcado:
 * `comprobar` compara con ella y no con la base viva, que para entonces ya ha cambiado. Las
 * instantáneas de todas las bases se toman seguidas, antes de volcar ninguna: así un pedido y su cobro
 * están los dos en la copia, o ninguno, salvo los que caigan en esos milisegundos.
 *
 * Cada base se vuelca con pg_dump y se cifra por trozos con @lumen/crypto (XChaCha20-Poly1305): una
 * copia cortada, reordenada o con otra clave no se restaura. La clave sale del gestor de secretos
 * (BACKUP_KEY) y la conexión de BACKUP_DATABASE_URL, nunca de la línea de órdenes.
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, mkdirSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Client } from 'pg';
import {
  initCrypto,
  KEY_BYTES,
  streamCipherChunkBytes,
  streamDecryptor,
  streamEncryptor,
  streamHeaderBytes,
  STREAM_CHUNK_BYTES,
} from '@lumen/crypto';

/** Las bases de infra/postgres/init.sql: una por módulo (NFR-08). */
export const DATABASES = [
  'lumen_identity',
  'lumen_messaging',
  'lumen_social',
  'lumen_citas',
  'lumen_moderation',
  'lumen_staff',
  'lumen_support',
  'lumen_analytics',
  'lumen_ledger',
  'lumen_comida',
  'lumen_tienda',
  'lumen_trabajo',
];
const SUFFIX = '.dump.enc';
const FINGERPRINTS = 'huellas.json';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reparte un flujo en trozos de tamaño fijo y marca el último. */
async function* fixedChunks(source: AsyncIterable<Buffer>, size: number) {
  let pending = Buffer.alloc(0);
  for await (const data of source) {
    pending = Buffer.concat([pending, data]);
    while (pending.length > size) {
      yield { chunk: pending.subarray(0, size), last: false };
      pending = pending.subarray(size);
    }
  }
  yield { chunk: pending, last: true };
}

/** Cifra un flujo: cabecera y trozos sellados; el último lleva la marca final. */
export async function* seal(key: Uint8Array, source: AsyncIterable<Buffer>) {
  const encryptor = streamEncryptor(key);
  yield Buffer.from(encryptor.header);
  for await (const { chunk, last } of fixedChunks(source, STREAM_CHUNK_BYTES)) {
    yield Buffer.from(encryptor.push(chunk, last));
  }
}

/** Descifra lo que `seal` produjo; falla si falta el final o algo se ha tocado. */
export async function* open(key: Uint8Array, source: AsyncIterable<Buffer>) {
  const header = streamHeaderBytes();
  let decryptor: ReturnType<typeof streamDecryptor> | null = null;
  let finished = false;
  let pending = Buffer.alloc(0);
  const pull = (chunk: Buffer) => {
    if (finished) throw new Error('Datos después del final de la copia');
    const { data, last } = decryptor!.pull(chunk);
    finished = last;
    return Buffer.from(data);
  };
  for await (const data of source) {
    pending = Buffer.concat([pending, data]);
    if (!decryptor) {
      if (pending.length < header) continue;
      decryptor = streamDecryptor(key, pending.subarray(0, header));
      pending = pending.subarray(header);
    }
    while (pending.length > streamCipherChunkBytes()) {
      yield pull(pending.subarray(0, streamCipherChunkBytes()));
      pending = pending.subarray(streamCipherChunkBytes());
    }
  }
  if (!decryptor) throw new Error('Copia vacía');
  if (pending.length) yield pull(pending);
  if (!finished) throw new Error('Copia incompleta');
}

/** Conexión de pg_dump y pg_restore desde BACKUP_DATABASE_URL, por variables de entorno. */
function pgEnv(): NodeJS.ProcessEnv {
  const url = new URL(required('BACKUP_DATABASE_URL'));
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGOPTIONS: '-c client_min_messages=warning',
  };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta ${name}`);
  return value;
}

function backupKey(): Uint8Array {
  const key = Buffer.from(required('BACKUP_KEY'), 'base64');
  if (key.length !== KEY_BYTES) throw new Error(`BACKUP_KEY debe tener ${KEY_BYTES} bytes`);
  return key;
}

/** Ejecuta una herramienta de PostgreSQL y espera a que acabe bien. */
function run(command: string, args: string[], input?: AsyncIterable<Buffer>) {
  const child = spawn(command, args, { env: pgEnv(), stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} terminó con ${code}`)),
    );
  });
  // Si la entrada falla (una copia tocada no se descifra), la orden también.
  const fed = input ? pipeline(Readable.from(input), child.stdin) : (child.stdin.end(), undefined);
  return { stdout: child.stdout, done: Promise.all([exited, fed]).then(() => undefined) };
}

/** Huella de una base: cada tabla de cada esquema con su número exacto de filas. */
const FINGERPRINT = `select coalesce(string_agg(name || '=' || (xpath('/row/n/text()',
  query_to_xml('select count(*) as n from ' || name, false, true, '')))[1]::text,
  ', ' order by name), '') as huella
  from (select format('%I.%I', table_schema, table_name) as name from information_schema.tables
    where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')) t`;

function clientOf(database: string): Client {
  const url = new URL(required('BACKUP_DATABASE_URL'));
  url.pathname = `/${database}`;
  return new Client({ connectionString: url.href });
}

async function withDatabase<T>(database: string, use: (client: Client) => Promise<T>): Promise<T> {
  const client = clientOf(database);
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

const fingerprint = async (client: Client): Promise<string> =>
  (await client.query<{ huella: string }>(FINGERPRINT)).rows[0]!.huella;

interface Snapshot {
  database: string;
  client: Client;
  id: string;
}

/** Fija lo que hay ahora en una base; vale mientras no se cierre su conexión. */
async function snapshotOf(database: string, client: Client): Promise<Snapshot> {
  await client.query('begin isolation level repeatable read read only');
  const { rows } = await client.query<{ id: string }>('select pg_export_snapshot() as id');
  return { database, client, id: rows[0]!.id };
}

/** Vuelca y cifra una instantánea, y devuelve la huella de lo mismo que ha volcado. */
async function dump({ database, client, id }: Snapshot, file: string, key: Uint8Array) {
  const { stdout, done } = run('pg_dump', [
    ...['--format=custom', '--no-owner', `--snapshot=${id}`],
    ...['-d', database],
  ]);
  const sealed = pipeline(seal(key, stdout), createWriteStream(file, { mode: 0o600 }));
  await Promise.all([sealed, done]);
  return fingerprint(client);
}

export async function backup(
  dir: string,
  day = new Date().toISOString().slice(0, 10),
  databases = DATABASES,
) {
  await initCrypto();
  const key = backupKey();
  const target = join(dir, day);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  const fingerprints: Record<string, string> = {};
  const clients = databases.map(clientOf);
  try {
    // Primero se conecta con todas, que es lo lento, y luego se fijan a la vez.
    await Promise.all(clients.map((client) => client.connect()));
    const snapshots = await Promise.all(databases.map((name, i) => snapshotOf(name, clients[i]!)));
    for (const snapshot of snapshots) {
      const { database } = snapshot;
      fingerprints[database] = await dump(snapshot, join(target, database + SUFFIX), key);
      process.stdout.write(`${database}: copia cifrada\n`);
    }
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
  // Va lo último: una copia sin huellas es una copia a medias.
  await writeFile(join(target, FINGERPRINTS), JSON.stringify(fingerprints), { mode: 0o600 });
  return target;
}

const onServer = (order: string) => withDatabase('postgres', (client) => client.query(order));

/** Restaura la copia de una base en otra nueva y dice si tiene las mismas tablas y filas. */
async function restoresLike(
  expected: string | undefined,
  database: string,
  file: string,
  target: string,
): Promise<boolean> {
  let ok = false;
  if (expected) {
    await onServer(`drop database if exists ${target}`);
    await onServer(`create database ${target}`);
    try {
      const source = open(backupKey(), createReadStream(file));
      await run('pg_restore', ['--no-owner', '--exit-on-error', '-d', target], source).done;
      ok = (await withDatabase(target, fingerprint)) === expected;
    } catch (error) {
      process.stderr.write(`${database}: ${(error as Error).message}\n`);
    }
  }
  process.stdout.write(`${database}: ${ok ? 'restaurada igual que la original' : 'NO vale'}\n`);
  return ok;
}

/** Restaura las copias de un día, cada una en `<base><suffix>`, y falla si alguna no vale. */
async function restoreDay(dir: string, day: string, databases: string[], suffix: string) {
  const fingerprints = JSON.parse(
    await readFile(join(dir, day, FINGERPRINTS), 'utf8').catch(() => {
      throw new Error(`No hay copia del ${day}, o no se terminó`);
    }),
  ) as Record<string, string>;
  const failures: string[] = [];
  for (const database of databases) {
    const file = join(dir, day, database + SUFFIX);
    if (!(await restoresLike(fingerprints[database], database, file, database + suffix))) {
      failures.push(database);
    }
  }
  if (failures.length) throw new Error(`Restauración incompleta: ${failures.join(', ')}`);
}

const dropAll = async (databases: string[], suffix: string) => {
  for (const database of databases) await onServer(`drop database if exists ${database}${suffix}`);
};

/** Restaura la última copia en bases temporales y falla si falta alguna o no coincide con su huella. */
export async function restoreCheck(dir: string, databases = DATABASES) {
  await initCrypto();
  const day = readdirSync(dir)
    .filter((name) => DAY.test(name))
    .sort()
    .at(-1);
  if (!day) throw new Error('No hay copias');
  await restoreDay(dir, day, databases, '_restore_check').finally(() =>
    dropAll(databases, '_restore_check'),
  );
}

/**
 * Vuelve a la copia de un día. Se restaura todo aparte y solo si las doce bases valen se cambian los
 * nombres, a la vez: o vuelven todas o no se toca ninguna. Lo que había queda en `<base>_anterior`.
 */
export async function restore(dir: string, day: string, databases = DATABASES) {
  if (!DAY.test(day)) throw new Error('El día se escribe AAAA-MM-DD');
  await initCrypto();
  await withDatabase('postgres', async (client) => {
    const { rows } = await client.query<{ datname: string }>(
      'select distinct datname from pg_stat_activity where datname = any($1)',
      [databases],
    );
    if (rows.length) {
      throw new Error(`Para antes el servidor: ${rows.map((r) => r.datname).join(', ')} en uso`);
    }
    // Nunca se borran solas: pueden ser lo único que queda de los datos buenos.
    const { rowCount } = await client.query('select from pg_database where datname = any($1)', [
      databases.map((name) => `${name}_anterior`),
    ]);
    if (rowCount) throw new Error('Quedan bases «_anterior» de otra vuelta atrás: bórralas antes');
  });
  await restoreDay(dir, day, databases, '_nueva').catch(async (error: unknown) => {
    await dropAll(databases, '_nueva');
    throw error;
  });
  await withDatabase('postgres', async (client) => {
    const { rows } = await client.query<{ datname: string }>(
      'select datname from pg_database where datname = any($1)',
      [databases],
    );
    const renames = [
      ...rows.map(({ datname }) => `alter database ${datname} rename to ${datname}_anterior`),
      ...databases.map((name) => `alter database ${name}_nueva rename to ${name}`),
    ];
    // Una sola orden es una sola transacción.
    await client.query(renames.join(';'));
  });
}

if (require.main === module) {
  const dir = process.env.BACKUP_DIR ?? 'backups';
  const [command, day = ''] = process.argv.slice(2);
  const commands: Record<string, () => Promise<unknown>> = {
    copia: () => backup(dir),
    comprobar: () => restoreCheck(dir),
    restaurar: () => restore(dir, day),
  };
  const task = commands[command ?? '']?.();
  if (!task) {
    console.error('Uso: backup.js copia | comprobar | restaurar AAAA-MM-DD');
    process.exit(2);
  }
  task.catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}

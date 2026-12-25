/**
 * Copias de seguridad diarias y su prueba de restauración (NFR-16, SEC-24).
 *
 *   node dist/ops/backup.js copia        → una copia cifrada de cada base en BACKUP_DIR/AAAA-MM-DD/
 *   node dist/ops/backup.js comprobar    → restaura la última copia en bases temporales y compara
 *
 * Al copiar se guarda la huella de cada base, tomada de la misma instantánea que el volcado:
 * `comprobar` compara con ella y no con la base viva, que para entonces ya ha cambiado. Las copias de
 * bases distintas son de momentos distintos: el dinero y los pedidos se cuadran con las tareas de
 * cada hora (docs/ALOJAMIENTO.md, «Restaurar»).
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

async function withDatabase<T>(database: string, use: (client: Client) => Promise<T>): Promise<T> {
  const url = new URL(required('BACKUP_DATABASE_URL'));
  url.pathname = `/${database}`;
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

const fingerprint = async (client: Client): Promise<string> =>
  (await client.query<{ huella: string }>(FINGERPRINT)).rows[0]!.huella;

/** Vuelca y cifra una base, y devuelve la huella de lo mismo que ha volcado. */
async function dumpDatabase(database: string, file: string, key: Uint8Array): Promise<string> {
  return withDatabase(database, async (client) => {
    await client.query('begin isolation level repeatable read read only');
    const { rows } = await client.query<{ id: string }>('select pg_export_snapshot() as id');
    const dump = run('pg_dump', [
      ...['--format=custom', '--no-owner', `--snapshot=${rows[0]!.id}`],
      ...['-d', database],
    ]);
    const sealed = pipeline(seal(key, dump.stdout), createWriteStream(file, { mode: 0o600 }));
    await Promise.all([sealed, dump.done]);
    return fingerprint(client);
  });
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
  for (const database of databases) {
    fingerprints[database] = await dumpDatabase(database, join(target, database + SUFFIX), key);
    process.stdout.write(`${database}: copia cifrada\n`);
  }
  // Va lo último: una copia sin huellas es una copia a medias.
  await writeFile(join(target, FINGERPRINTS), JSON.stringify(fingerprints), { mode: 0o600 });
  return target;
}

/** Restaura la copia de una base en otra temporal y dice si tiene las mismas tablas y filas. */
async function restoresLike(expected: string | undefined, database: string, file: string) {
  if (!expected) return false;
  const scratch = `${database}_restore_check`;
  const onServer = (order: string) => withDatabase('postgres', (client) => client.query(order));
  await onServer(`drop database if exists ${scratch}`);
  await onServer(`create database ${scratch}`);
  try {
    const source = open(backupKey(), createReadStream(file));
    await run('pg_restore', ['--no-owner', '--exit-on-error', '-d', scratch], source).done;
    return (await withDatabase(scratch, fingerprint)) === expected;
  } catch (error) {
    process.stderr.write(`${database}: ${(error as Error).message}\n`);
    return false;
  } finally {
    await onServer(`drop database if exists ${scratch}`);
  }
}

/** Restaura la última copia de todas las bases y falla si falta alguna o no coincide con su huella. */
export async function restoreCheck(dir: string, databases = DATABASES) {
  await initCrypto();
  const day = readdirSync(dir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name))
    .sort()
    .at(-1);
  if (!day) throw new Error('No hay copias');
  const fingerprints = JSON.parse(
    await readFile(join(dir, day, FINGERPRINTS), 'utf8').catch(() => {
      throw new Error(`La copia del ${day} no se terminó`);
    }),
  ) as Record<string, string>;
  const failures: string[] = [];
  for (const database of databases) {
    const file = join(dir, day, database + SUFFIX);
    const ok = await restoresLike(fingerprints[database], database, file);
    process.stdout.write(`${database}: ${ok ? 'restaurada igual que la original' : 'NO vale'}\n`);
    if (!ok) failures.push(database);
  }
  if (failures.length) throw new Error(`Restauración incompleta: ${failures.join(', ')}`);
}

if (require.main === module) {
  const dir = process.env.BACKUP_DIR ?? 'backups';
  const command = process.argv[2];
  const task =
    command === 'copia' ? backup(dir) : command === 'comprobar' ? restoreCheck(dir) : null;
  if (!task) {
    console.error('Uso: backup.js copia | comprobar');
    process.exit(2);
  }
  task.catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}

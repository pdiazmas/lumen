/**
 * Copias de seguridad diarias y su prueba de restauración (NFR-16, SEC-24).
 *
 *   node dist/ops/backup.js copia        → una copia cifrada de cada base en BACKUP_DIR/AAAA-MM-DD/
 *   node dist/ops/backup.js comprobar    → restaura la última copia en bases temporales y compara
 *
 * Cada base se vuelca con pg_dump y se cifra por trozos con @lumen/crypto (XChaCha20-Poly1305): una
 * copia cortada, reordenada o con otra clave no se restaura. La clave sale del gestor de secretos
 * (BACKUP_KEY) y la conexión de variables PG*, nunca de la línea de órdenes.
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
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

/** Conexión de pg_dump, pg_restore y psql desde BACKUP_DATABASE_URL, por variables de entorno. */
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

async function query(database: string, sql: string): Promise<string> {
  const psql = run('psql', [
    '--no-psqlrc',
    '--tuples-only',
    '--no-align',
    '-d',
    database,
    '-c',
    sql,
  ]);
  let out = '';
  for await (const data of psql.stdout) out += data;
  await psql.done;
  return out.trim();
}

/** Huella de una base: cada tabla con su número exacto de filas. */
const FINGERPRINT = `select string_agg(table_name || '=' || (xpath('/row/n/text()',
  query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text,
  ', ' order by table_name) from information_schema.tables where table_schema = 'public'`;

export async function backup(dir: string, day = new Date().toISOString().slice(0, 10)) {
  await initCrypto();
  const key = backupKey();
  const target = join(dir, day);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  for (const database of DATABASES) {
    const dump = run('pg_dump', ['--format=custom', '--no-owner', '-d', database]);
    await Promise.all([
      pipeline(
        seal(key, dump.stdout),
        createWriteStream(join(target, database + SUFFIX), { mode: 0o600 }),
      ),
      dump.done,
    ]);
    process.stdout.write(`${database}: copia cifrada\n`);
  }
  return target;
}

/** Restaura cada copia en una base temporal y comprueba que tiene las mismas tablas y filas. */
export async function restoreCheck(dir: string) {
  await initCrypto();
  const key = backupKey();
  const day = readdirSync(dir).sort().at(-1);
  if (!day) throw new Error('No hay copias');
  const failures: string[] = [];
  for (const file of readdirSync(join(dir, day)).filter((f) => f.endsWith(SUFFIX))) {
    const database = file.slice(0, -SUFFIX.length);
    if (!DATABASES.includes(database)) continue;
    const scratch = `${database}_restore_check`;
    await query('postgres', `drop database if exists ${scratch}`);
    await query('postgres', `create database ${scratch}`);
    try {
      const source = open(key, createReadStream(join(dir, day, file)));
      await run('pg_restore', ['--no-owner', '--exit-on-error', '-d', scratch], source).done;
      const expected = await query(database, FINGERPRINT);
      const restored = await query(scratch, FINGERPRINT);
      const ok = restored === expected;
      process.stdout.write(
        `${database}: ${ok ? 'restaurada igual que la original' : 'NO coincide'}\n`,
      );
      if (!ok) failures.push(database);
    } finally {
      await query('postgres', `drop database if exists ${scratch}`);
    }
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

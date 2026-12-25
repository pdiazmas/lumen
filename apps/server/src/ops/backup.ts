/**
 * Copias de seguridad diarias y su prueba de restauración (NFR-16, SEC-24).
 *
 *   node dist/ops/backup.js copia        → una copia cifrada de cada base en BACKUP_DIR/AAAA-MM-DD/
 *   node dist/ops/backup.js comprobar    → restaura la última copia en bases temporales y compara
 *   node dist/ops/backup.js restaurar AAAA-MM-DD → vuelve a la copia de ese día (servidor parado)
 *   node dist/ops/backup.js repetir-bajas → el servidor vuelve a borrar las cuentas borradas después de
 *                                           la copia a la que se ha vuelto
 *   node dist/ops/backup.js terminar     → borra lo que había antes de restaurar (`<base>_anterior`)
 *
 * Si ya había copia de ese día, la primera se conserva con su hora: AAAA-MM-DD_HHMM.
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
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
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
import { STAFF_MIGRATIONS } from '@lumen/staff';
import { applyMigrations } from '../database';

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
/** Una copia: la última de ese día o, con su hora, una anterior. */
const COPY = /^\d{4}-\d{2}-\d{2}(_\d{4})?$/;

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

const withDatabase = <T>(database: string, use: (client: Client) => Promise<T>): Promise<T> =>
  withClient(clientOf(database), use);

async function withClient<T>(client: Client, use: (client: Client) => Promise<T>): Promise<T> {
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
  // Aparte hasta que esté entera: a medias no puede llevarse por delante la buena de hoy (SIM-02).
  const target = join(dir, `${day}.parcial`);
  await rm(target, { recursive: true, force: true });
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
  const final = join(dir, day);
  await setAside(final);
  await rename(target, final);
  return final;
}

/** Si ya hay una copia de ese día, pasa a llamarse también con la hora en que se terminó. */
async function setAside(folder: string): Promise<void> {
  const done = await stat(join(folder, FINGERPRINTS)).catch(() => null);
  // Sin huellas no llegó a acabarse: no vale nada.
  if (!done) return rm(folder, { recursive: true, force: true });
  const time = done.mtime.toISOString().slice(11, 16).replace(':', '');
  await rm(`${folder}_${time}`, { recursive: true, force: true });
  await rename(folder, `${folder}_${time}`);
}

const onServer = (order: string) => withDatabase('postgres', (client) => client.query(order));

/** Restaura la copia de una base en otra nueva y dice si tiene las mismas tablas y filas. */
async function restoresLike(
  expected: string,
  database: string,
  file: string,
  target: string,
): Promise<boolean> {
  let ok = false;
  await onServer(`drop database if exists ${target}`);
  await onServer(`create database ${target}`);
  try {
    const source = open(backupKey(), createReadStream(file));
    await run('pg_restore', ['--no-owner', '--exit-on-error', '-d', target], source).done;
    ok = (await withDatabase(target, fingerprint)) === expected;
  } catch (error) {
    process.stderr.write(`${database}: ${(error as Error).message}\n`);
  }
  process.stdout.write(`${database}: ${ok ? 'restaurada igual que la original' : 'NO vale'}\n`);
  return ok;
}

/**
 * Las bases que hay en la copia de un día, con su huella. Pueden no ser las de ahora: una copia de antes
 * de un módulo nuevo sigue siendo buena (ACT-01).
 */
async function copyOf(dir: string, day: string): Promise<Record<string, string>> {
  const fingerprints = await readFile(join(dir, day, FINGERPRINTS), 'utf8').catch(() => {
    throw new Error(`No hay copia del ${day}, o no se terminó`);
  });
  return JSON.parse(fingerprints) as Record<string, string>;
}

/** Restaura las copias de un día, cada una en `<base><suffix>`, y falla si alguna no vale. */
async function restoreDay(folder: string, fingerprints: Record<string, string>, suffix: string) {
  const failures: string[] = [];
  for (const [database, expected] of Object.entries(fingerprints)) {
    const file = join(folder, database + SUFFIX);
    if (!(await restoresLike(expected, database, file, database + suffix))) {
      failures.push(database);
    }
  }
  if (failures.length) throw new Error(`Restauración incompleta: ${failures.join(', ')}`);
}

/** Quita las bases de una restauración. Las de `_anterior`, solo cuando alguien lo pide. */
const dropAll = (suffix: '_nueva' | '_restore_check' | '_anterior') =>
  withDatabase('postgres', async (client) => {
    const { rows } = await client.query<{ statement: string }>(
      "select format('drop database %I', datname) as statement from pg_database where datname ~ $1",
      [`^lumen_[a-z]+${suffix}$`],
    );
    for (const { statement } of rows) await client.query(statement);
    return rows.length;
  });

/** Restaura la última copia en bases temporales y falla si falta alguna o no coincide con su huella. */
export async function restoreCheck(dir: string) {
  await initCrypto();
  const day = readdirSync(dir)
    .filter((name) => DAY.test(name))
    .sort()
    .at(-1);
  if (!day) throw new Error('No hay copias');
  await restoreDay(join(dir, day), await copyOf(dir, day), '_restore_check').finally(() =>
    dropAll('_restore_check'),
  );
}

/**
 * Lo que está en pausa por una avería sigue en pausa al volver atrás: si no, Banco abriría y pagaría
 * lo programado nada más arrancar, antes de que nadie lo revise (ACT-02).
 */
async function keepPauses(staff: string) {
  const paused = await withDatabase(staff, async (client) => {
    const { rows } = await client.query<{ known: boolean }>(
      "select to_regclass('staff.pauses') is not null as known",
    );
    if (!rows[0]!.known) return [];
    return (await client.query<{ pillar: string }>('select * from staff.pauses')).rows;
  });
  if (!paused.length) return;
  const restored = `${staff}_nueva`;
  const url = new URL(required('BACKUP_DATABASE_URL'));
  url.pathname = `/${restored}`;
  // La copia puede ser de antes de que hubiera pausas.
  await applyMigrations(url.href, STAFF_MIGRATIONS);
  await withDatabase(restored, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'select id from staff.members order by created_at limit 1',
    );
    if (!rows[0]) throw new Error('Hay pilares en pausa y en la copia no hay nadie del personal');
    await client.query('delete from staff.pauses');
    // Si quien lo paró entró después de la copia, queda a nombre de la primera persona del equipo.
    await client.query(
      `insert into staff.pauses select (json_populate_record(p, json_build_object('member_id',
          coalesce((select id from staff.members where id = p.member_id), $2)))).*
        from json_populate_recordset(null::staff.pauses, $1) p`,
      [JSON.stringify(paused), rows[0].id],
    );
  });
  for (const { pillar } of paused) process.stdout.write(`${pillar}: sigue en pausa\n`);
}

/**
 * Vuelve a la copia de un día. Se restaura todo aparte y solo si las doce bases valen se cambian los
 * nombres, a la vez: o vuelven todas o no se toca ninguna. Lo que había queda en `<base>_anterior`. La
 * de un módulo que aún no existía ese día se queda vacía: sus datos son de después.
 */
export async function restore(
  dir: string,
  day: string,
  expected = DATABASES,
  staff = 'lumen_staff',
) {
  if (!COPY.test(day)) throw new Error('El día se escribe AAAA-MM-DD, o AAAA-MM-DD_HHMM');
  await initCrypto();
  const copy = await copyOf(dir, day);
  const databases = [...new Set([...expected, ...Object.keys(copy)])];
  const current = await withDatabase('postgres', async (client) => {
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
    const existing = await client.query<{ datname: string }>(
      'select datname from pg_database where datname = any($1)',
      [databases],
    );
    return existing.rows.map(({ datname }) => datname);
  });
  try {
    await restoreDay(join(dir, day), copy, '_nueva');
    for (const database of databases.filter((name) => !(name in copy))) {
      await onServer(`create database ${database}_nueva`);
      process.stdout.write(`${database}: no existía ese día, queda vacía\n`);
    }
    if (current.includes(staff)) await keepPauses(staff);
    const renames = [
      ...current.map((name) => `alter database ${name} rename to ${name}_anterior`),
      ...databases.map((name) => `alter database ${name}_nueva rename to ${name}`),
    ];
    // Una sola orden es una sola transacción.
    await onServer(renames.join(';'));
    if (current.length)
      process.stdout.write(
        'Lo decidido y borrado después de la copia ha vuelto a estar como antes. Mira «Después de restaurar» en docs/ALOJAMIENTO.md\n',
      );
  } catch (error) {
    await dropAll('_nueva');
    throw error;
  }
}

const accountIds = async (client: Client): Promise<string[]> => {
  const { rows } = await client.query<{ id: string }>('select id from identity.accounts');
  return rows.map(({ id }) => id);
};

/**
 * Pide al servidor que repita las bajas posteriores a la copia: las cuentas que han vuelto y ya no
 * estaban en lo que había antes de restaurar (SIM-09). No se hace solo al restaurar: si lo que se
 * arregla es justo un borrado por error, las volvería a borrar. Las sesiones se cierran ya.
 * `previous`: la dirección de lo que había antes, si no está en el mismo servidor (Neon).
 */
export async function repeatDeletions(identity = 'lumen_identity', previous = ''): Promise<number> {
  const before = new Set(
    await (previous
      ? withClient(new Client(previous), accountIds)
      : withDatabase(`${identity}_anterior`, accountIds)),
  );
  return withDatabase(identity, async (client) => {
    const deleted = (await accountIds(client)).filter((id) => !before.has(id));
    await client.query('begin');
    await client.query('create schema if not exists server');
    await client.query('create table if not exists server.deleted_accounts (id uuid primary key)');
    await client.query(
      'insert into server.deleted_accounts select unnest($1::uuid[]) on conflict do nothing',
      [deleted],
    );
    await client.query(
      'update identity.sessions set revoked_at = now() where revoked_at is null and account_id = any($1::uuid[])',
      [deleted],
    );
    await client.query('commit');
    return deleted.length;
  });
}

const say = (text: string) => process.stdout.write(`${text}\n`);

if (require.main === module) {
  const dir = process.env.BACKUP_DIR ?? 'backups';
  const [command, day = ''] = process.argv.slice(2);
  const commands: Record<string, () => Promise<unknown>> = {
    copia: () => backup(dir),
    comprobar: () => restoreCheck(dir),
    restaurar: () => restore(dir, day),
    'repetir-bajas': async () =>
      say(
        `Bajas por repetir: ${await repeatDeletions(undefined, day)}. El servidor las hace en la próxima hora`,
      ),
    terminar: async () => say(`Bases «_anterior» borradas: ${await dropAll('_anterior')}`),
  };
  const task = commands[command ?? '']?.();
  if (!task) {
    console.error(
      'Uso: backup.js copia | comprobar | restaurar AAAA-MM-DD | repetir-bajas [BASE DE ANTES] | terminar',
    );
    process.exit(2);
  }
  task.catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}

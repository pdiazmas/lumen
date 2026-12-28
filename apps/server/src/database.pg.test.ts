import { SUPPORT_MIGRATIONS, supportSchema } from '@lumen/support';
import { sql } from 'drizzle-orm';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { join } from 'node:path';
import { Client } from 'pg';
import { generateKey, initCrypto } from '@lumen/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  applyMigrations,
  createPool,
  openDatabase,
  POOL_LIMITS,
  rememberDatabases,
} from './database';
import { DATABASES } from './ops/backup';
import { toErrorResponse } from './security/errors';
import { freshDatabase, onServer } from './testing/postgres';

const NAME = 'lumen_pruebas';

const cutConnections = () =>
  onServer(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [NAME],
  );

/** Un intermediario que, cuando se calla, se queda con lo que recibe y no cierra nada. */
async function relayTo(url: string) {
  const target = new URL(url);
  const { hostname, port } = target;
  const state = { silent: false, refuse: 0 };
  const sockets: Socket[] = [];
  const server = createServer((client) => {
    if (state.refuse-- > 0) return client.destroy();
    const upstream = connect(Number(port || 5432), hostname);
    sockets.push(client, upstream);
    for (const socket of [client, upstream]) socket.on('error', () => undefined);
    let lost = false;
    client.on('data', (data) => {
      lost ||= state.silent;
      if (!lost) upstream.write(data);
    });
    upstream.on('data', (data) => client.write(data));
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  target.hostname = '127.0.0.1';
  target.port = String((server.address() as AddressInfo).port);
  const close = () => {
    server.close();
    for (const socket of sockets) socket.destroy();
  };
  return { url: target.href, state, close };
}

describe('Base de datos con PostgreSQL real', () => {
  let url: string;
  beforeEach(async () => {
    url = await freshDatabase(NAME);
  });

  test('un corte en mitad de una transacción falla esa petición y el servidor sigue', async () => {
    const { db, close } = await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS);
    const cut = db.transaction(async (tx) => {
      await tx.execute(sql`select 1`);
      await cutConnections();
      await new Promise((resolve) => setTimeout(resolve, 100));
      await tx.execute(sql`select 1`);
    });
    await expect(cut).rejects.toThrow();
    const { rows } = await db.execute(sql`select count(*)::int as n from support.cases`);
    expect(rows).toEqual([{ n: 0 }]);
    await close();
  });

  test('dos procesos que arrancan a la vez crean la base y la migran una sola vez', async () => {
    const opened = await Promise.all(
      [1, 2, 3].map(() => openDatabase(url, supportSchema, SUPPORT_MIGRATIONS)),
    );
    const { rows } = await opened[0]!.db.execute(
      sql`select count(*) = count(distinct hash) as once from drizzle.__drizzle_migrations`,
    );
    expect(rows).toEqual([{ once: true }]);
    await Promise.all(opened.map(({ close }) => close()));
  });

  test('una base que ya existía y falta no se crea vacía: el servidor se para (SIM-02)', async () => {
    const other = await freshDatabase('lumen_vecina');
    const open = (at: string) => openDatabase(at, supportSchema, SUPPORT_MIGRATIONS);
    const [one, two] = [await open(url), await open(other)];
    await rememberDatabases();
    await rememberDatabases();
    await Promise.all([one.close(), two.close()]);
    await freshDatabase(NAME);
    await expect(open(url)).rejects.toThrow(`Falta ${NAME}, que ya existía`);
    // Borrada a propósito, se crea a mano y todo sigue.
    await onServer(`create database ${NAME}`);
    await open(url).then(({ close }) => close());
    await freshDatabase('lumen_vecina');
  });

  test('una vecina que se borra justo al ir a preguntarle no impide crear la nueva (SIM-02)', async () => {
    const neighbour = 'lumen_vecina';
    await freshDatabase(neighbour);
    await onServer(`create database ${neighbour}`);
    const connect = Client.prototype.connect as () => Promise<Client>;
    const spy = jest.spyOn(Client.prototype, 'connect') as unknown as jest.SpyInstance;
    spy.mockImplementation(async function (this: Client) {
      await connect.call(this);
      if (this.database !== neighbour) return;
      const cut = once(this, 'error');
      await freshDatabase(neighbour);
      await cut;
    });
    try {
      const { close } = await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS);
      await close();
    } finally {
      spy.mockRestore();
    }
  });

  test('abrir una base ya migrada gasta una sola conexión antes del grupo (REN-04)', async () => {
    await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS).then(({ close }) => close());
    const connect = jest.spyOn(Client.prototype, 'connect');
    const { close } = await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS);
    expect(connect).toHaveBeenCalledTimes(1);
    connect.mockRestore();
    await close();
  });

  test('si una migración falla no queda nada a medias', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'migraciones-'));
    mkdirSync(join(folder, 'meta'));
    writeFileSync(
      join(folder, 'meta/_journal.json'),
      JSON.stringify({ entries: [{ idx: 0, when: 1, tag: '0000_rota', breakpoints: true }] }),
    );
    writeFileSync(join(folder, '0000_rota.sql'), 'create table a (id int); select no_existe();');
    await expect(openDatabase(url, supportSchema, folder)).rejects.toThrow();
    const pool = createPool(url);
    expect((await pool.query("select to_regclass('a') as t")).rows).toEqual([{ t: null }]);
    await pool.end();
  });

  test('una migración que encuentra una tabla en uso no se queda delante de quien lee (ACT-08)', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'migraciones-'));
    mkdirSync(join(folder, 'meta'));
    writeFileSync(
      join(folder, 'meta/_journal.json'),
      JSON.stringify({ entries: [{ idx: 0, when: 1, tag: '0000_a', breakpoints: true }] }),
    );
    writeFileSync(join(folder, '0000_a.sql'), 'alter table public.a add column m int;');
    await onServer(`create database ${NAME}`);
    const pool = createPool(url);
    await pool.query('create table public.a (n int)');
    const reader = await pool.connect();
    await reader.query('begin');
    await reader.query('select * from a');
    const waits = { lockMs: 100, retryMs: 300, tries: 10 };
    const migrated = applyMigrations(url, folder, undefined, waits);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await reader.query('commit');
    reader.release();
    await migrated;
    expect((await pool.query('select m from a')).rows).toEqual([]);
    await pool.end();
  });

  test('una consulta atascada se corta, el módulo sigue y se responde 503', async () => {
    await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS).then(({ close }) => close());
    const pool = createPool(url, { statement_timeout: 200 });
    const error = await pool.query('select pg_sleep(5)').catch((e: unknown) => e);
    expect(toErrorResponse(error).status).toBe(503);
    expect((await pool.query('select 1 as n')).rows).toEqual([{ n: 1 }]);
    await pool.end();
  });

  test('si la red se calla, cada petición acaba y al volver el módulo funciona (OPE-03)', async () => {
    await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS).then(({ close }) => close());
    const relay = await relayTo(url);
    const pool = createPool(relay.url, {
      max: 2,
      query_timeout: 200,
      connectionTimeoutMillis: 1_000,
    });
    const db = drizzle({ client: pool });
    const inTransaction = () => db.transaction((tx) => tx.execute(sql`select 1`));
    await Promise.all([inTransaction(), inTransaction()]);
    relay.state.silent = true;
    // Las dos conexiones abiertas se pierden en el `begin`, que Drizzle no devuelve al grupo.
    for (const result of await Promise.allSettled([inTransaction(), inTransaction()])) {
      expect(toErrorResponse((result as PromiseRejectedResult).reason).status).toBe(503);
    }
    relay.state.silent = false;
    await new Promise((resolve) => setTimeout(resolve, 300));
    await expect(Promise.all([inTransaction(), inTransaction()])).resolves.toHaveLength(2);
    expect(pool.totalCount).toBe(2);
    await pool.end();
    relay.close();
  });

  test('un corte al arrancar se reintenta, y una base que no vuelve acaba en error (DOR-04)', async () => {
    const relay = await relayTo(url);
    const start = () =>
      applyMigrations(relay.url, SUPPORT_MIGRATIONS, undefined, {
        ...{ lockMs: 1_000, retryMs: 10, tries: 10 },
      });
    relay.state.refuse = 2;
    await expect(start()).resolves.toBeUndefined();
    relay.state.refuse = 4;
    await expect(start()).rejects.toThrow();
    relay.close();
  });

  test('con otra clave maestra no se arranca (OPE-04)', async () => {
    await initCrypto();
    const key = { variable: 'IDENTITY_MASTER_KEY', value: generateKey() };
    const start = (masterKey: typeof key) =>
      openDatabase(url, supportSchema, SUPPORT_MIGRATIONS, masterKey).then(({ close }) => close());
    await start(key);
    await start(key);
    await expect(start({ ...key, value: generateKey() })).rejects.toThrow('IDENTITY_MASTER_KEY');
  });

  test('dos servidores a la vez caben en las conexiones de PostgreSQL (OPE-06)', () => {
    expect(DATABASES.length * POOL_LIMITS.max * 2).toBeLessThan(97);
  });

  test('sin conexiones libres no se espera para siempre', async () => {
    await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS).then(({ close }) => close());
    const pool = createPool(url, { max: 1, connectionTimeoutMillis: 200 });
    const busy = await pool.connect();
    const error = await pool.query('select 1').catch((e: unknown) => e);
    expect(toErrorResponse(error).status).toBe(503);
    busy.release();
    await pool.end();
  });
});

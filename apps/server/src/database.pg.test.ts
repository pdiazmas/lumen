import { SUPPORT_MIGRATIONS, supportSchema } from '@lumen/support';
import { sql } from 'drizzle-orm';
import { createPool, openDatabase } from './database';
import { toErrorResponse } from './security/errors';
import { freshDatabase, onServer } from './testing/postgres';

const NAME = 'lumen_pruebas';

const cutConnections = () =>
  onServer(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [NAME],
  );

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

  test('una consulta atascada se corta, el módulo sigue y se responde 503', async () => {
    await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS).then(({ close }) => close());
    const pool = createPool(url, { statement_timeout: 200 });
    const error = await pool.query('select pg_sleep(5)').catch((e: unknown) => e);
    expect(toErrorResponse(error).status).toBe(503);
    expect((await pool.query('select 1 as n')).rows).toEqual([{ n: 1 }]);
    await pool.end();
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

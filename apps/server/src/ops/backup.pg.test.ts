import { generateKey, initCrypto } from '@lumen/crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { freshDatabase, onServer } from '../testing/postgres';
import { backup, restore, restoreCheck } from './backup';

const NAME = 'lumen_copiada';
const DAY = '2026-12-24';

describe('copia y restauración con PostgreSQL real (NFR-16)', () => {
  let dir: string;
  let url: string;
  const run = async (sql: string) => {
    const client = new Client({ connectionString: url });
    await client.connect();
    await client.query(sql).finally(() => client.end());
  };

  beforeEach(async () => {
    await initCrypto();
    url = await freshDatabase(NAME);
    await onServer(`create database ${NAME}`);
    await run(`create schema social; create table social.posts as select generate_series(1, 5) n`);
    process.env.BACKUP_DATABASE_URL = url;
    process.env.BACKUP_KEY = Buffer.from(generateKey()).toString('base64');
    dir = await mkdtemp(join(tmpdir(), 'lumen-copias-'));
    await backup(dir, DAY, [NAME]);
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  test('se compara con lo que había al copiar, no con la base viva', async () => {
    await run('insert into social.posts values (6)');
    await expect(restoreCheck(dir, [NAME])).resolves.toBeUndefined();
  });

  test('una copia con menos filas que su huella no vale', async () => {
    await run('delete from social.posts where n = 5');
    await backup(join(dir, 'otra'), DAY, [NAME]);
    const file = `${NAME}.dump.enc`;
    await cp(join(dir, 'otra', DAY, file), join(dir, DAY, file));
    await expect(restoreCheck(dir, [NAME])).rejects.toThrow(NAME);
  });

  test('falta una base o la copia no se terminó: falla', async () => {
    await expect(restoreCheck(dir, [NAME, 'lumen_perdida'])).rejects.toThrow('lumen_perdida');
    await rm(join(dir, DAY, 'huellas.json'));
    await expect(restoreCheck(dir, [NAME])).rejects.toThrow('no se terminó');
  });

  describe('volver a una copia (OPE-02)', () => {
    const count = async () => {
      const client = new Client({ connectionString: url });
      await client.connect();
      const { rows } = await client
        .query<{ n: number }>('select count(*)::int n from social.posts')
        .finally(() => client.end());
      return rows[0]!.n;
    };
    beforeEach(() => onServer(`drop database if exists ${NAME}_anterior`));
    afterEach(() => onServer(`drop database if exists ${NAME}_anterior`));

    test('vuelve lo que había al copiar y lo de ahora queda aparte', async () => {
      await run('delete from social.posts');
      await restore(dir, DAY, [NAME]);
      expect(await count()).toBe(5);
      // Una segunda vuelta atrás no puede llevarse lo apartado.
      await expect(restore(dir, DAY, [NAME])).rejects.toThrow('_anterior');
    });

    test('si una base no vale o el servidor está en marcha, no se toca nada', async () => {
      await run('delete from social.posts where n > 2');
      await expect(restore(dir, DAY, [NAME, 'lumen_perdida'])).rejects.toThrow('lumen_perdida');
      expect(await count()).toBe(2);
      const using = new Client({ connectionString: url });
      await using.connect();
      await expect(restore(dir, DAY, [NAME])).rejects.toThrow('Para antes el servidor');
      await using.end();
    });
  });
});

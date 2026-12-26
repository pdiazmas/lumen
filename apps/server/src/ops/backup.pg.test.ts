import { generateKey, initCrypto } from '@lumen/crypto';
import { cp, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Client } from 'pg';
import { freshDatabase, onServer } from '../testing/postgres';
import { STAFF_MIGRATIONS, staffSchema } from '@lumen/staff';
import { openDatabase } from '../database';
import { backup, repeatDeletions, restore, restoreCheck } from './backup';

const NAME = 'lumen_copiada';
const DAY = '2026-12-24';

describe('copia y restauración con PostgreSQL real (NFR-16)', () => {
  let dir: string;
  let url: string;
  const run = async (sql: string) => {
    const client = new Client({ connectionString: url });
    await client.connect();
    await client.query(sql).finally(() => client.end());
    await released();
  };
  /** PostgreSQL tarda un instante en soltar una conexión cerrada, y restaurar exige que no haya. */
  const released = async () => {
    const open = 'select from pg_stat_activity where datname = $1';
    while ((await onServer(open, [NAME])).length) await setTimeout(20);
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
    await expect(restoreCheck(dir)).resolves.toBeUndefined();
  });

  test('una copia con menos filas que su huella no vale', async () => {
    await run('delete from social.posts where n = 5');
    await backup(join(dir, 'otra'), DAY, [NAME]);
    const file = `${NAME}.dump.enc`;
    await cp(join(dir, 'otra', DAY, file), join(dir, DAY, file));
    await expect(restoreCheck(dir)).rejects.toThrow(NAME);
  });

  test('falta el archivo de una base o la copia no se terminó: falla', async () => {
    await rm(join(dir, DAY, `${NAME}.dump.enc`));
    await expect(restoreCheck(dir)).rejects.toThrow(NAME);
    await rm(join(dir, DAY, 'huellas.json'));
    await expect(restoreCheck(dir)).rejects.toThrow('no se terminó');
  });

  test('la segunda copia del día no pisa la primera, y si falla a medias la deja como estaba (SIM-02)', async () => {
    await expect(backup(dir, DAY, [NAME, 'lumen_falta'])).rejects.toThrow();
    await expect(restoreCheck(dir)).resolves.toBeUndefined();
    await run('delete from social.posts');
    await backup(dir, DAY, [NAME]);
    const [last, first] = (await readdir(dir)).sort();
    expect([last, first]).toEqual([DAY, expect.stringMatching(/^2026-12-24_\d{4}$/)]);
    await onServer(`drop database if exists ${NAME}_anterior`);
    await restore(dir, first!, [NAME]);
    const client = new Client({ connectionString: url });
    await client.connect();
    const { rowCount } = await client.query('select from social.posts');
    await client.end();
    expect(rowCount).toBe(5);
    await onServer(`drop database if exists ${NAME}_anterior`);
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

    test('una copia de antes de un módulo nuevo vale, y el módulo queda vacío (ACT-01)', async () => {
      await freshDatabase('lumen_estrenada');
      await run('delete from social.posts');
      await restore(dir, DAY, [NAME, 'lumen_estrenada']);
      expect(await count()).toBe(5);
      const created = await onServer('select from pg_database where datname = $1', [
        'lumen_estrenada',
      ]);
      expect(created).toHaveLength(1);
      await freshDatabase('lumen_estrenada');
    });

    test('lo que estaba en pausa sigue en pausa (ACT-02)', async () => {
      const staffUrl = await freshDatabase('lumen_personal');
      await onServer('drop database if exists lumen_personal_anterior');
      await openDatabase(staffUrl, staffSchema, STAFF_MIGRATIONS).then(({ close }) => close());
      const staff = async (sql: string) => {
        const client = new Client({ connectionString: staffUrl });
        await client.connect();
        return client.query<{ reason: string }>(sql).finally(() => client.end());
      };
      const member = '01900000-0000-7000-8000-000000000001';
      await staff(`insert into staff.members (id, name, role, active, created_at)
        values ('${member}', 'Marta', 'seguridad', true, now())`);
      await backup(dir, DAY, ['lumen_personal']);
      // Quien para Banco ha entrado en el equipo después de la copia.
      const newcomer = '01900000-0000-7000-8000-000000000002';
      await staff(`insert into staff.members (id, name, role, active, created_at)
        values ('${newcomer}', 'Joan', 'seguridad', true, now())`);
      await staff(`insert into staff.pauses values
        ('banco', '${newcomer}', 'Cobros dobles', now()), ('comida', '${member}', 'Avería', now())`);
      await restore(dir, DAY, ['lumen_personal'], 'lumen_personal');
      const { rows } = await staff('select reason, member_id from staff.pauses order by pillar');
      expect(rows).toEqual([
        { reason: 'Cobros dobles', member_id: member },
        { reason: 'Avería', member_id: member },
      ]);
      await freshDatabase('lumen_personal');
      await onServer('drop database if exists lumen_personal_anterior');
    });

    test('las cuentas borradas después de la copia se pueden volver a borrar (SIM-09)', async () => {
      const [ana, beto] = [1, 2].map((n) => `01900000-0000-7000-8000-00000000000${n}`);
      await run(`create schema identity; create table identity.accounts (id uuid primary key);
        create table identity.sessions (account_id uuid, revoked_at timestamptz);
        insert into identity.accounts values ('${ana}'), ('${beto}');
        insert into identity.sessions values ('${ana}', null), ('${beto}', null)`);
      await backup(dir, DAY, [NAME]);
      await run(`delete from identity.accounts where id = '${beto}'`);
      await restore(dir, DAY, [NAME]);
      expect(await repeatDeletions(NAME)).toBe(1);
      const client = new Client({ connectionString: url });
      await client.connect();
      const asked = await client.query('select id from server.deleted_accounts');
      const open = await client.query(
        'select account_id from identity.sessions where revoked_at is null',
      );
      await client.end();
      expect(asked.rows).toEqual([{ id: beto }]);
      expect(open.rows).toEqual([{ account_id: ana }]);
    });

    test('si una base no vale o el servidor está en marcha, no se toca nada', async () => {
      await run('delete from social.posts where n > 2');
      const file = join(dir, DAY, `${NAME}.dump.enc`);
      await rename(file, `${file}.fuera`);
      await expect(restore(dir, DAY, [NAME])).rejects.toThrow(NAME);
      await rename(`${file}.fuera`, file);
      expect(await count()).toBe(2);
      const using = new Client({ connectionString: url });
      await using.connect();
      await expect(restore(dir, DAY, [NAME])).rejects.toThrow('Para antes el servidor');
      await using.end();
    });
  });
});

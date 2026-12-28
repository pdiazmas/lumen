import { PGlite } from '@electric-sql/pglite';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../..');

/** De una a unas pocas filas, que PostgreSQL recorre enteras sin que se note: caducan en minutos. */
const SMALL = [
  'identity.contacts',
  'identity.passkeys',
  'identity.pending_logins',
  'identity.verifications',
  'identity.webauthn_challenges',
];

/**
 * Al borrar una fila, PostgreSQL busca las que la señalan. Sin índice lee la tabla entera por cada
 * una: una baja con cientos de publicaciones tardaba minutos (GRA-01).
 */
test('lo que se borra en cascada se encuentra por un índice', async () => {
  const db = new PGlite();
  for (const file of globSync('{core,core/services,pillars}/*/drizzle/*.sql', { cwd: ROOT }).sort())
    await db.exec(readFileSync(join(ROOT, file), 'utf8'));
  const { rows } = await db.query<{ child: string; column: string }>(`
    select c.conrelid::regclass::text as child, a.attname as column
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confdeltype in ('c', 'n')
      and not exists (
        select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]
      )
    order by 1, 2`);
  expect(rows.filter(({ child }) => !SMALL.includes(child))).toEqual([]);
  await db.close();
}, 60_000);

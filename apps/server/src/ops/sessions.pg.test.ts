import { generateKey, initCrypto } from '@lumen/crypto';
import { IDENTITY_MIGRATIONS } from '@lumen/identity';
import { enrollMember } from '@lumen/staff/testing';
import { Client } from 'pg';
import { loadStaffConfig } from '../config';
import { applyMigrations } from '../database';
import { openStaff } from '../moderation/bootstrap';
import { freshDatabase } from '../testing/postgres';
import { closeAllSessions } from './sessions';

test('una orden cierra las sesiones de todas las personas y del panel, o las de una fecha en adelante (SIM-03)', async () => {
  await initCrypto();
  const identity = await freshDatabase('lumen_sesiones');
  const staffUrl = await freshDatabase('lumen_equipo');
  await applyMigrations(identity, IDENTITY_MIGRATIONS);
  const env = {
    IDENTITY_DATABASE_URL: identity,
    STAFF_DATABASE_URL: staffUrl,
    STAFF_MASTER_KEY: Buffer.from(generateKey()).toString('base64'),
  };
  const { staff, close } = await openStaff(loadStaffConfig(env));
  const { token } = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));

  const client = new Client({ connectionString: identity });
  await client.connect();
  const account = '01900000-0000-7000-8000-000000000001';
  await client.query(
    `insert into identity.accounts (id, terms_version, adult_confirmed_at, created_at)
     values ($1, '2026-12', now(), now())`,
    [account],
  );
  const open = (n: number, at: string) =>
    client.query(
      `insert into identity.sessions (id, account_id, device_name, platform, created_at, last_seen_at)
       values ($1, $2, 'iPhone', 'ios', $3, $3)`,
      [`01900000-0000-7000-8000-00000000001${n}`, account, at],
    );
  await open(1, '2026-12-01T10:00Z');
  await open(2, '2026-12-20T10:00Z');

  expect(await closeAllSessions(env, new Date('2026-12-10'))).toEqual({ people: 1, team: 1 });
  expect(await staff.sessions.authenticate(token)).toBeNull();
  expect(await closeAllSessions(env)).toEqual({ people: 1, team: 0 });
  const { entries, intact } = await staff.audit.page({ days: 1 });
  expect(entries[0]).toMatchObject({ staff: null, action: 'Cierre de todas las sesiones' });
  expect(intact).toBe(true);
  await client.end();
  await close();
  await freshDatabase('lumen_sesiones');
  await freshDatabase('lumen_equipo');
});

import type { Identity } from '@lumen/identity';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { bootstrapTrabajo, trabajoWalletPort } from './bootstrap';

/** La base de verdad se cambia por una en memoria: aquí se mira lo que se enchufa al pilar. */
jest.mock('../database', () => ({
  openDatabase: async (_url: string, schema: never, migrationsFolder: string) => {
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle } = await import('drizzle-orm/pglite');
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    const db = drizzle({ client: new PGlite(), schema });
    await migrate(db, { migrationsFolder });
    return { db };
  },
}));

const ANYONE = '01900000-0000-7000-8000-000000000001';
const identity = {
  directory: { profiles: async () => [{ verified: true }] },
  passkeys: { list: async () => [] },
} as unknown as Identity;
const start = async (env: string, employerPasskeyRequired: boolean) => {
  const config = { env, trabajo: { databaseUrl: 'memoria', employerPasskeyRequired } };
  return (await bootstrapTrabajo(config as unknown as AppConfig, identity)).trabajo!;
};

describe('arranque de Trabajo', () => {
  test('en producción no hay ofertas inventadas y la passkey es obligatoria (EMP-09)', async () => {
    const trabajo = await start('production', true);
    expect(await trabajo.jobs.search(ANYONE, {})).toEqual([]);
    expect(await trabajo.ctx.identity.hasPasskey(ANYONE)).toBe(false);
  });

  test('en desarrollo arranca con las de prueba y sin exigir passkey', async () => {
    const trabajo = await start('development', false);
    expect((await trabajo.jobs.search(ANYONE, {})).length).toBeGreaterThan(0);
    expect(await trabajo.ctx.identity.hasPasskey(ANYONE)).toBe(true);
  });

  test('el turno se paga como nómina: es lo que después busca el repaso (BAN-18, TRA-27)', async () => {
    const payroll = jest.fn(async () => ({ id: 'movimiento' }));
    const port = trabajoWalletPort({ payments: { payroll } } as unknown as Wallet);
    const payment = { to: 'marta', amountCents: 5500, concept: 'Barra', idempotencyKey: 'c' };
    expect(await port.pay('laia', payment)).toEqual({ id: 'movimiento' });
    expect(payroll).toHaveBeenCalledWith('laia', payment);
  });
});

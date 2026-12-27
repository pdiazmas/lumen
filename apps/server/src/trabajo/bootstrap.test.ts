import type { Identity } from '@lumen/identity';
import type { Wallet } from '@lumen/wallet';
import { trabajoIdentityPort, trabajoWalletPort } from './bootstrap';

/** Una identidad de mentira con lo único que el puerto consulta. */
const identityWith = (passkeys: number) =>
  ({
    directory: { profiles: async () => [{ verified: true }] },
    passkeys: { list: async () => Array.from({ length: passkeys }, () => ({})) },
  }) as unknown as Identity;

describe('la identidad vista desde Trabajo (EMP-09)', () => {
  test('donde la passkey es obligatoria, solo vale quien tiene alguna', async () => {
    expect(await trabajoIdentityPort(identityWith(0), true).hasPasskey('a')).toBe(false);
    expect(await trabajoIdentityPort(identityWith(1), true).hasPasskey('a')).toBe(true);
  });

  test('donde no lo es, no se consulta', async () => {
    expect(await trabajoIdentityPort(identityWith(0)).hasPasskey('a')).toBe(true);
  });
});

describe('la Cartera vista desde Trabajo (TRA-27)', () => {
  test('el contrato va como origen de la nómina: la Cartera lo paga una sola vez', async () => {
    const payroll = jest.fn(async () => ({ id: 'movimiento' }));
    const port = trabajoWalletPort({ payments: { payroll } } as unknown as Wallet);
    const payment = { to: 'marta', amountCents: 5500, concept: 'Barra', idempotencyKey: 'c1' };
    expect(await port.pay('laia', payment)).toEqual({ id: 'movimiento' });
    expect(payroll).toHaveBeenCalledWith('laia', payment, 'contrato:c1');
  });
});

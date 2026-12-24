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
  test('busca el pago de un turno por la persona que lo pagó y su clave', async () => {
    const findPayroll = jest.fn(async () => ({ id: 'movimiento' }));
    const port = trabajoWalletPort({ payments: { findPayroll } } as unknown as Wallet);
    expect(await port.findPayment('laia', 'contrato')).toEqual({ id: 'movimiento' });
    expect(findPayroll).toHaveBeenCalledWith('laia', 'contrato');
  });
});

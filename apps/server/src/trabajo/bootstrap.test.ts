import type { Identity } from '@lumen/identity';
import { trabajoIdentityPort } from './bootstrap';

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

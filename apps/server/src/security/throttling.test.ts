import { LumenError } from '@lumen/contracts';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { AUTH_THROTTLE } from '../identity/auth.controller';
import { PROFILE_READS_PER_HOUR, ProfileReadsGuard } from './throttling';

const asAccount = (accountId: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ principal: { accountId, sessionId: 's' } }) }),
  }) as unknown as ExecutionContext;

describe('lecturas de perfiles por cuenta (SEC-30)', () => {
  test('pasado el máximo por hora se bloquea a esa cuenta y no a las demás', async () => {
    const storage = new ThrottlerStorageService();
    const guard = new ProfileReadsGuard(storage);
    for (let i = 0; i < PROFILE_READS_PER_HOUR; i++)
      await expect(guard.canActivate(asAccount('scraper'))).resolves.toBe(true);
    await expect(guard.canActivate(asAccount('scraper'))).rejects.toEqual(
      new LumenError('RATE_LIMITED'),
    );
    await expect(guard.canActivate(asAccount('marta'))).resolves.toBe(true);
    storage.onApplicationShutdown();
  });
});

describe('límite de las rutas de acceso (SEG-02)', () => {
  test('cuenta por IP aunque cada petición traiga un token inventado distinto', () => {
    const from = (authorization: string) =>
      AUTH_THROTTLE.default.getTracker({ ip: '203.0.113.7', headers: { authorization } });
    expect(from('Bearer uno')).toBe(from('Bearer otro'));
    expect(from('Bearer uno')).toBe('ip:203.0.113.7');
  });
});

import { LumenError } from '@lumen/contracts';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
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

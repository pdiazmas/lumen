import {
  DirectorySearchQuerySchema,
  IdSchema,
  LumenError,
  type PublicProfile,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Get, Inject, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodPipe, ZodQuery } from '../security/validation';
import { IDENTITY } from './tokens';
import { ProfileReads } from '../security/throttling';

/** Encontrar a alguien por @usuario para escribirle (NUC-02). Límite estricto contra el rastreo. */
@Controller('v1')
export class DirectoryController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @ProfileReads()
  @Get('directory')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async search(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(DirectorySearchQuerySchema) query: { q: string },
  ): Promise<{ profiles: PublicProfile[] }> {
    return { profiles: await this.identity.directory.search(me.accountId, query.q) };
  }

  @ProfileReads()
  @Get('profiles/:accountId')
  async profile(
    @CurrentPrincipal() me: Principal,
    @Param('accountId', new ZodPipe(IdSchema)) accountId: string,
  ): Promise<PublicProfile> {
    if (await this.identity.blocks.isBlockedBetween(me.accountId, accountId)) {
      throw new LumenError('NOT_FOUND');
    }
    return this.identity.directory.profile(accountId);
  }
}

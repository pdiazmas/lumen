import { VerificationSessionIdSchema, type VerificationResult } from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen } from '../security/decorators';
import { ZodPipe } from '../security/validation';
import { IDENTITY } from './tokens';

/** Verificación de identidad y edad de la cuenta propia (NUC-05, NUC-06). También sirve para reactivar una cuenta congelada. */
@Controller('v1/identity-verification')
@AllowFrozen()
@AllowClosed()
export class VerificationController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @Post()
  @HttpCode(200)
  @Throttle(perHour(10))
  start(@CurrentPrincipal() me: Principal) {
    return this.identity.verification.start(me.accountId);
  }

  @Post(':sessionId/complete')
  @HttpCode(200)
  complete(
    @CurrentPrincipal() me: Principal,
    @Param('sessionId', new ZodPipe(VerificationSessionIdSchema)) sessionId: string,
  ): Promise<VerificationResult> {
    return this.identity.verification.complete(me.accountId, sessionId);
  }
}

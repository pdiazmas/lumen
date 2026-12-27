import {
  RecoveryFinishRequestSchema,
  RecoveryRequestSchema,
  RecoveryStartRequestSchema,
  RecoveryVerifyRequestSchema,
  type AuthResult,
  type RecoveryStatus,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Public } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { AUTH_THROTTLE } from './auth.controller';
import { IDENTITY } from './tokens';

/** Recuperar la cuenta sin poder entrar (NUC-14). Pública: quien la usa no tiene sesión. */
@Controller('v1/recovery')
@Public()
@Throttle(AUTH_THROTTLE)
export class RecoveryController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @Post()
  @HttpCode(200)
  start(@ZodBody(RecoveryStartRequestSchema) body: z.infer<typeof RecoveryStartRequestSchema>) {
    return this.identity.recovery.start(body.username);
  }

  @Post('verify')
  @HttpCode(200)
  verify(
    @ZodBody(RecoveryVerifyRequestSchema) body: z.infer<typeof RecoveryVerifyRequestSchema>,
  ): Promise<RecoveryStatus> {
    return this.identity.recovery.verify(body.recoveryId, body.language);
  }

  @Post('status')
  @HttpCode(200)
  status(
    @ZodBody(RecoveryRequestSchema) body: z.infer<typeof RecoveryRequestSchema>,
  ): Promise<RecoveryStatus> {
    return this.identity.recovery.status(body.recoveryId);
  }

  @Post('finish')
  @HttpCode(200)
  finish(
    @ZodBody(RecoveryFinishRequestSchema) body: z.infer<typeof RecoveryFinishRequestSchema>,
  ): Promise<AuthResult> {
    return this.identity.recovery.finish(body.recoveryId, body.device);
  }
}

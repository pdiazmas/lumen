import {
  SupportOpenSchema,
  SupportWriteSchema,
  type SupportCase,
  type SupportOpen,
  type SupportThread,
  type SupportWrite,
} from '@lumen/contracts';
import type { Support } from '@lumen/support';
import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { SUPPORT } from '../moderation/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen } from '../security/decorators';
import { ZodBody } from '../security/validation';

/**
 * Ayuda y soporte (m-trv-soporte, m-trv-soporte-chat): solo los casos propios. También con la cuenta
 * congelada, que es cuando más falta hace.
 */
@AllowFrozen()
@AllowClosed()
@Controller('v1/support/cases')
export class SupportController {
  constructor(@Inject(SUPPORT) private readonly support: Support) {}

  @Get()
  mine(@CurrentPrincipal() me: Principal): Promise<SupportCase[]> {
    return this.support.cases.mine(me.accountId);
  }

  @Post()
  @HttpCode(201)
  @Throttle(perHour(10))
  open(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SupportOpenSchema) body: SupportOpen,
  ): Promise<SupportCase> {
    return this.support.cases.open(me.accountId, body);
  }

  @Get(':id')
  thread(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SupportThread> {
    return this.support.cases.thread(me.accountId, id);
  }

  @Post(':id/messages')
  @HttpCode(204)
  @Throttle(perHour(60))
  write(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(SupportWriteSchema) body: SupportWrite,
  ): Promise<void> {
    return this.support.cases.write(me.accountId, id, body);
  }
}

import {
  InvitationAcceptSchema,
  PlusSubscribeSchema,
  type InvitationAccept,
  type Invitations,
  type PlusStatus,
  type PlusSubscribe,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { IDENTITY } from './tokens';

/** LUMEN Plus (NUC-21) e invitaciones (TRV-13). Las compras las confirma la tienda del servidor. */
@Controller('v1')
export class PlusController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @Get('plus')
  @AllowFrozen()
  @AllowClosed()
  status(@CurrentPrincipal() me: Principal): Promise<PlusStatus> {
    return this.identity.plus.status(me.accountId);
  }

  @Post('plus')
  @HttpCode(200)
  @Throttle(perHour(10))
  subscribe(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PlusSubscribeSchema) body: PlusSubscribe,
  ): Promise<PlusStatus> {
    return this.identity.plus.subscribe(me.accountId, body);
  }

  /** Dejar de pagar no depende de poder usar la cuenta. */
  @Post('plus/cancel')
  @AllowFrozen()
  @AllowClosed()
  @HttpCode(200)
  @Throttle(perHour(10))
  cancel(@CurrentPrincipal() me: Principal): Promise<PlusStatus> {
    return this.identity.plus.cancel(me.accountId);
  }

  @Get('invitations')
  invitations(@CurrentPrincipal() me: Principal): Promise<Invitations> {
    return this.identity.invitations.mine(me.accountId);
  }

  @Post('invitations/accept')
  @HttpCode(204)
  @Throttle(perHour(10))
  accept(
    @CurrentPrincipal() me: Principal,
    @ZodBody(InvitationAcceptSchema) body: InvitationAccept,
  ): Promise<void> {
    return this.identity.invitations.accept(me.accountId, body.code);
  }
}

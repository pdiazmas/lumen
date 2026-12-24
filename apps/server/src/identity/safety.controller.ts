import {
  BlockRequestSchema,
  IdSchema,
  NotificationPrefsSchema,
  UnfreezeRequestSchema,
  type BlockedAccount,
  type BlockRequest,
  type NotificationPrefs,
  type PendingRecovery,
  type UnfreezeRequest,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowFrozen } from '../security/decorators';
import { ZodBody, ZodPipe } from '../security/validation';
import { BLOCK_LISTENERS, IDENTITY, type BlockListener } from './tokens';

/** Reactivar prueba una contraseña o una passkey: pocos intentos por hora. */
const UNFREEZE_THROTTLE = { default: { limit: 5, ttl: 3_600_000 } };

/** Bloqueos, avisos, bloqueo de emergencia y recuperaciones en curso de la cuenta propia. */
@Controller('v1')
export class SafetyController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(BLOCK_LISTENERS) private readonly blockListeners: BlockListener[],
  ) {}

  @Get('blocks')
  async blocked(@CurrentPrincipal() me: Principal): Promise<{ blocked: BlockedAccount[] }> {
    return { blocked: await this.identity.blocks.list(me.accountId) };
  }

  @Post('blocks')
  @HttpCode(204)
  async block(@CurrentPrincipal() me: Principal, @ZodBody(BlockRequestSchema) body: BlockRequest) {
    await this.identity.blocks.block(me.accountId, body.accountId);
    for (const listener of this.blockListeners) await listener(me.accountId, body.accountId);
  }

  @Delete('blocks/:accountId')
  @HttpCode(204)
  unblock(
    @CurrentPrincipal() me: Principal,
    @Param('accountId', new ZodPipe(IdSchema)) accountId: string,
  ) {
    return this.identity.blocks.unblock(me.accountId, accountId);
  }

  @Get('notification-preferences')
  notificationPrefs(@CurrentPrincipal() me: Principal): Promise<NotificationPrefs> {
    return this.identity.notificationPrefs.get(me.accountId);
  }

  @Put('notification-preferences')
  setNotificationPrefs(
    @CurrentPrincipal() me: Principal,
    @ZodBody(NotificationPrefsSchema) body: NotificationPrefs,
  ): Promise<NotificationPrefs> {
    return this.identity.notificationPrefs.set(me.accountId, body);
  }

  @Post('account/freeze')
  @HttpCode(204)
  freeze(@CurrentPrincipal() me: Principal) {
    return this.identity.emergency.freeze(me);
  }

  @Post('account/unfreeze')
  @Throttle(UNFREEZE_THROTTLE)
  @HttpCode(204)
  @AllowFrozen()
  unfreeze(
    @CurrentPrincipal() me: Principal,
    @ZodBody(UnfreezeRequestSchema) body: UnfreezeRequest,
  ) {
    return this.identity.emergency.unfreeze(me.accountId, body);
  }

  @Get('account/recovery')
  @AllowFrozen()
  pendingRecovery(@CurrentPrincipal() me: Principal): Promise<PendingRecovery> {
    return this.identity.recovery.pending(me.accountId);
  }

  @Delete('account/recovery')
  @HttpCode(204)
  @AllowFrozen()
  cancelRecovery(@CurrentPrincipal() me: Principal) {
    return this.identity.recovery.cancel(me.accountId);
  }
}

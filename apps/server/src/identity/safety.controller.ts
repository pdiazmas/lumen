import {
  BlockRequestSchema,
  IdSchema,
  NotificationPrefsSchema,
  PushTokenSchema,
  UnfreezeRequestSchema,
  type BlockedAccount,
  type BlockRequest,
  type NotificationPrefs,
  type PendingRecovery,
  type PushToken,
  type UnfreezeRequest,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config';
import { LaterFields } from '../http/later-fields';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen, RecentlyConfirmed } from '../security/decorators';
import { ZodBody, ZodPipe } from '../security/validation';
import { BLOCK_LISTENERS, IDENTITY, type BlockListener } from './tokens';

/** Bloqueos, avisos, bloqueo de emergencia y recuperaciones en curso de la cuenta propia. */
@Controller('v1')
export class SafetyController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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
  @LaterFields('tienda')
  notificationPrefs(@CurrentPrincipal() me: Principal): Promise<NotificationPrefs> {
    return this.identity.notificationPrefs.get(me.accountId);
  }

  @Put('notification-preferences')
  @LaterFields('tienda')
  setNotificationPrefs(
    @CurrentPrincipal() me: Principal,
    @ZodBody(NotificationPrefsSchema) body: NotificationPrefs,
  ): Promise<NotificationPrefs> {
    return this.identity.notificationPrefs.set(me.accountId, body);
  }

  @Put('push-token')
  @HttpCode(204)
  async setPushToken(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PushTokenSchema) body: PushToken,
  ): Promise<void> {
    // Sin avisos configurados no serviría de nada: no se guarda.
    if (this.config.apns) await this.identity.pushTokens.register(me, body);
  }

  @Post('account/freeze')
  @HttpCode(204)
  freeze(@CurrentPrincipal() me: Principal) {
    return this.identity.emergency.freeze(me);
  }

  @Post('account/unfreeze')
  @HttpCode(204)
  @AllowFrozen()
  @AllowClosed()
  unfreeze(
    @CurrentPrincipal() me: Principal,
    @ZodBody(UnfreezeRequestSchema) body: UnfreezeRequest,
  ) {
    return this.identity.emergency.unfreeze(me, body);
  }

  @Get('account/recovery')
  @AllowFrozen()
  @AllowClosed()
  pendingRecovery(@CurrentPrincipal() me: Principal): Promise<PendingRecovery> {
    return this.identity.recovery.pending(me.accountId);
  }

  @Delete('account/recovery')
  @HttpCode(204)
  @AllowFrozen()
  @AllowClosed()
  @RecentlyConfirmed()
  cancelRecovery(@CurrentPrincipal() me: Principal) {
    return this.identity.recovery.cancel(me);
  }
}

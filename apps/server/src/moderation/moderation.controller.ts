import {
  AccountReportSchema,
  AppealRequestSchema,
  IllegalContentNoticeSchema,
  LumenError,
  type AccountReport,
  type AppealRequest,
  type IllegalContentNotice,
  type MyModeration,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour, perHourByIp } from '../http/routes';
import { BLOCK_LISTENERS, IDENTITY, type BlockListener } from '../identity/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen, Public } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { MODERATION } from './tokens';

/**
 * Denuncias desde cualquier parte, «Tus denuncias», reclamaciones (DSA art. 20) y avisos de
 * contenido ilegal de cualquiera, con o sin cuenta (DSA art. 16).
 */
@Controller('v1')
export class ModerationController {
  constructor(
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(BLOCK_LISTENERS) private readonly blockListeners: BlockListener[],
  ) {}

  /** Denunciar una cuenta (m-trv-denunciar) y, si se pide, bloquearla en todo LUMEN. */
  @Post('reports')
  @HttpCode(201)
  @Throttle(perHour(30))
  async report(
    @CurrentPrincipal() me: Principal,
    @ZodBody(AccountReportSchema) body: AccountReport,
  ): Promise<{ id: string }> {
    if (body.accountId === me.accountId) throw new LumenError('VALIDATION_FAILED');
    // A una ya restringida también: si reincide hace falta un caso nuevo (MED-08).
    if (!(await this.identity.directory.isOpen(body.accountId))) throw new LumenError('NOT_FOUND');
    const id = await this.moderation.intake.report({
      origin: 'nucleo',
      target: 'cuenta',
      targetId: body.accountId,
      accountId: body.accountId,
      reporterId: me.accountId,
      reason: body.reason,
      sourceId: null,
      text: null,
    });
    if (body.block) {
      await this.identity.blocks.block(me.accountId, body.accountId);
      for (const listener of this.blockListeners) await listener(me.accountId, body.accountId);
    }
    return { id };
  }

  /** También congelada o cerrada: el plazo para reclamar corre igual. */
  @Get('moderation')
  @AllowFrozen()
  @AllowClosed()
  mine(@CurrentPrincipal() me: Principal): Promise<MyModeration> {
    return this.moderation.mine.get(me.accountId);
  }

  @Post('moderation/:caseId/appeals')
  @HttpCode(201)
  @AllowFrozen()
  @AllowClosed()
  @Throttle(perHour(10))
  async appeal(
    @CurrentPrincipal() me: Principal,
    @IdParam('caseId') caseId: string,
    @ZodBody(AppealRequestSchema) body: AppealRequest,
  ): Promise<{ id: string }> {
    return { id: await this.moderation.decisions.appeal(me.accountId, caseId, body) };
  }

  /** Público a propósito: la DSA exige que pueda avisar cualquiera, también sin cuenta. */
  @Public()
  @Post('illegal-content')
  @HttpCode(201)
  @Throttle(perHourByIp(10))
  async notice(
    @ZodBody(IllegalContentNoticeSchema) body: IllegalContentNotice,
  ): Promise<{ id: string }> {
    return { id: await this.moderation.intake.notice(body, null) };
  }
}

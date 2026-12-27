import {
  CashbackClaimSchema,
  DisputeCreateSchema,
  ScheduledPaymentCreateSchema,
  type Cashback,
  type CashbackClaim,
  type Dispute,
  type DisputeCreate,
  type DisputeList,
  type Movement,
  type ScheduledPayment,
  type ScheduledPaymentCreate,
  type ScheduledPaymentList,
  type SubscriptionList,
  type Allowance,
} from '@lumen/contracts';
import { Delete, Get, HttpCode, Post } from '@nestjs/common';
import { LaterFields } from '../http/later-fields';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, IdParam, ZodBody, type Principal } from '../http/pillar';
import { AllowClosed, AllowUnverified } from '../security/decorators';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

/** Pagos programados, suscripciones, reclamaciones de cargos y cashback (BAN-08, 21, 33, 40). */
@BancoRoutes()
export class BancoRecurringController extends BancoEndpoints {
  @AllowUnverified()
  @Get('scheduled')
  @LaterFields('ended')
  async scheduled(@CurrentPrincipal() me: Principal): Promise<ScheduledPaymentList> {
    return { scheduled: await this.wallet.scheduled.list(me.accountId) };
  }

  @Post('scheduled')
  @Throttle(MONEY_THROTTLE)
  schedule(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ScheduledPaymentCreateSchema) body: ScheduledPaymentCreate,
  ): Promise<ScheduledPayment> {
    return this.wallet.scheduled.create(me.accountId, body);
  }

  @AllowUnverified()
  @Delete('scheduled/:id')
  @HttpCode(204)
  cancelScheduled(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.wallet.scheduled.cancel(me.accountId, id);
  }

  @AllowUnverified()
  @Get('subscriptions')
  @LaterFields('previousCents')
  subscriptions(@CurrentPrincipal() me: Principal): Promise<SubscriptionList> {
    return this.wallet.subscriptions.list(me.accountId);
  }

  @AllowUnverified()
  @Get('disputes')
  async disputes(@CurrentPrincipal() me: Principal): Promise<DisputeList> {
    return { disputes: await this.wallet.disputes.list(me.accountId) };
  }

  /** El plazo para reclamar corre igual sin verificar. */
  @AllowUnverified()
  @Post('movements/:id/dispute')
  @Throttle(MONEY_THROTTLE)
  dispute(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DisputeCreateSchema) body: DisputeCreate,
  ): Promise<Dispute> {
    return this.wallet.disputes.open(me.accountId, id, body);
  }

  /** También con la cuenta limitada o cerrada: es lo que falta saber para sacar el dinero (R9B-03). */
  @AllowClosed()
  @AllowUnverified()
  @Get('allowance')
  async allowance(@CurrentPrincipal() me: Principal): Promise<Allowance> {
    const { id } = await this.wallet.accounts.require(me.accountId);
    return this.wallet.ledger.allowance(id);
  }

  @AllowUnverified()
  @Get('cashback')
  cashback(@CurrentPrincipal() me: Principal): Promise<Cashback> {
    return this.wallet.cashback.summary(me.accountId);
  }

  @Post('cashback/claim')
  @Throttle(MONEY_THROTTLE)
  claimCashback(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CashbackClaimSchema) body: CashbackClaim,
  ): Promise<Movement> {
    return this.wallet.cashback.claim(me.accountId, body.idempotencyKey);
  }
}

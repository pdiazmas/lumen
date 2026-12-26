import {
  BudgetSchema,
  MerchantBlockSchema,
  MonthQuerySchema,
  SepaTransferCreateSchema,
  SplitCreateSchema,
  TransferCheckSchema,
  type BeneficiaryList,
  type BlockedMerchantList,
  type MerchantBlock,
  type Budget,
  type MonthQuery,
  type MonthSummary,
  type Movement,
  type SepaTransferCreate,
  type Split,
  type SplitCreate,
  type SplitList,
  type Statement,
  type TransferCheck,
  type TransferCheckResult,
} from '@lumen/contracts';
import { Get, HttpCode, Post, Put } from '@nestjs/common';
import { LaterFields } from '../http/later-fields';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, ZodBody, ZodQuery, type Principal } from '../http/pillar';
import { AllowClosed, AllowUnverified } from '../security/decorators';
import { CHECK_THROTTLE, MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

/**
 * Transferencias a un IBAN, comercios bloqueados, gastos divididos, resumen del mes y extracto
 * (BAN-07, 10, 12, 20, 35).
 */
@BancoRoutes()
export class BancoExtrasController extends BancoEndpoints {
  @AllowUnverified()
  @Get('beneficiaries')
  async beneficiaries(@CurrentPrincipal() me: Principal): Promise<BeneficiaryList> {
    return { beneficiaries: await this.wallet.sepa.beneficiaries(me.accountId) };
  }

  @AllowUnverified()
  @AllowClosed()
  @Post('transfers')
  @Throttle(MONEY_THROTTLE)
  transfer(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SepaTransferCreateSchema) body: SepaTransferCreate,
  ): Promise<Movement> {
    return this.wallet.sepa.send(me.accountId, body);
  }

  /** Antes de confirmar: si el nombre es el del titular y desde cuándo se puede (USO-06, SEG-72). */
  @AllowUnverified()
  @AllowClosed()
  @Post('transfers/check')
  @HttpCode(200)
  @Throttle(CHECK_THROTTLE)
  checkTransfer(
    @CurrentPrincipal() me: Principal,
    @ZodBody(TransferCheckSchema) body: TransferCheck,
  ): Promise<TransferCheckResult> {
    return this.wallet.sepa.check(me.accountId, body);
  }

  @AllowUnverified()
  @Get('blocked-merchants')
  async blockedMerchants(@CurrentPrincipal() me: Principal): Promise<BlockedMerchantList> {
    return { merchants: await this.wallet.merchantBlocks.list(me.accountId) };
  }

  /** Frenar a un comercio protege la cuenta: vale también sin verificar. */
  @AllowUnverified()
  @Put('blocked-merchants')
  @Throttle(MONEY_THROTTLE)
  @HttpCode(204)
  blockMerchant(
    @CurrentPrincipal() me: Principal,
    @ZodBody(MerchantBlockSchema) body: MerchantBlock,
  ): Promise<void> {
    return this.wallet.merchantBlocks.block(me.accountId, body.merchant);
  }

  @Post('blocked-merchants/removal')
  @HttpCode(204)
  unblockMerchant(
    @CurrentPrincipal() me: Principal,
    @ZodBody(MerchantBlockSchema) body: MerchantBlock,
  ): Promise<void> {
    return this.wallet.merchantBlocks.unblock(me.accountId, body.merchant);
  }

  @AllowUnverified()
  @Get('splits')
  @LaterFields('unnamed')
  async splits(@CurrentPrincipal() me: Principal): Promise<SplitList> {
    return { splits: await this.wallet.splits.list(me.accountId) };
  }

  @Post('splits')
  @Throttle(MONEY_THROTTLE)
  split(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SplitCreateSchema) body: SplitCreate,
  ): Promise<Split> {
    return this.wallet.splits.create(me.accountId, body);
  }

  @AllowUnverified()
  @Get('summary')
  summary(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(MonthQuerySchema) query: MonthQuery,
  ): Promise<MonthSummary> {
    return this.wallet.insights.summary(me.accountId, query.month);
  }

  @AllowUnverified()
  @Get('statement')
  statement(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(MonthQuerySchema) query: MonthQuery,
  ): Promise<Statement> {
    return this.wallet.insights.statement(me.accountId, query.month);
  }

  @Put('budget')
  @HttpCode(204)
  budget(@CurrentPrincipal() me: Principal, @ZodBody(BudgetSchema) body: Budget): Promise<void> {
    return this.wallet.insights.setBudget(me.accountId, body.limitCents);
  }
}

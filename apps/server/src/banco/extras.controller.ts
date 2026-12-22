import {
  BudgetSchema,
  MonthQuerySchema,
  SepaTransferCreateSchema,
  SplitCreateSchema,
  type BeneficiaryList,
  type Budget,
  type MonthQuery,
  type MonthSummary,
  type Movement,
  type SepaTransferCreate,
  type Split,
  type SplitCreate,
  type SplitList,
  type Statement,
} from '@lumen/contracts';
import { Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, ZodBody, ZodQuery, type Principal } from '../http/pillar';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

/** Transferencias a un IBAN, gastos divididos, resumen del mes y extracto (BAN-10, 12, 20, 35). */
@BancoRoutes()
export class BancoExtrasController extends BancoEndpoints {
  @Get('beneficiaries')
  async beneficiaries(@CurrentPrincipal() me: Principal): Promise<BeneficiaryList> {
    return { beneficiaries: await this.wallet.sepa.beneficiaries(me.accountId) };
  }

  @Post('transfers')
  @Throttle(MONEY_THROTTLE)
  transfer(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SepaTransferCreateSchema) body: SepaTransferCreate,
  ): Promise<Movement> {
    return this.wallet.sepa.send(me.accountId, body);
  }

  @Get('splits')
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

  @Get('summary')
  summary(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(MonthQuerySchema) query: MonthQuery,
  ): Promise<MonthSummary> {
    return this.wallet.insights.summary(me.accountId, query.month);
  }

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

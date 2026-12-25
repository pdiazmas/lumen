import {
  DebitReturnSchema,
  LumenError,
  MandateUpdateSchema,
  SimulatedDebitSchema,
  type BankSecurity,
  type DebitReturn,
  type DirectDebitList,
  type MandateUpdate,
  type Movement,
  type SimulatedDebit,
} from '@lumen/contracts';
import { Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, IdParam, ZodBody, type Principal } from '../http/pillar';
import { AllowUnverified, RecentlyConfirmed } from '../security/decorators';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

/** Seguridad de la cuenta y recibos domiciliados (BAN-31, 32, 39). */
@BancoRoutes()
export class BancoSafetyController extends BancoEndpoints {
  /** Envíos parados por sospecha de fraude y llamada en curso del equipo de LUMEN (BAN-31, 32). */
  @AllowUnverified()
  @Get('security')
  security(@CurrentPrincipal() me: Principal): Promise<BankSecurity> {
    return this.wallet.fraud.state(me.accountId);
  }

  /** «He sido yo»: reanuda los envíos parados. Quien lo dice confirma antes que es quien es. */
  @AllowUnverified()
  @Post('security/release')
  @HttpCode(204)
  @RecentlyConfirmed()
  @Throttle(MONEY_THROTTLE)
  release(@CurrentPrincipal() me: Principal): Promise<void> {
    return this.wallet.fraud.release(me.accountId);
  }

  /** Quién puede pasar recibos a la cuenta y los últimos recibos (BAN-39). */
  @AllowUnverified()
  @Get('debits')
  debits(@CurrentPrincipal() me: Principal): Promise<DirectDebitList> {
    return this.wallet.debits.list(me.accountId);
  }

  /** Quitar o devolver a una empresa el permiso de pasar recibos. */
  @AllowUnverified()
  @Put('debits/mandates/:id')
  @HttpCode(204)
  @Throttle(MONEY_THROTTLE)
  setMandate(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(MandateUpdateSchema) body: MandateUpdate,
  ): Promise<void> {
    return this.wallet.debits.setAllowed(me.accountId, id, body.allowed);
  }

  /** Devolver un recibo en plazo: el dinero vuelve a la cuenta. */
  @AllowUnverified()
  @Post('debits/:id/return')
  @Throttle(MONEY_THROTTLE)
  returnDebit(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DebitReturnSchema) body: DebitReturn,
  ): Promise<Movement> {
    return this.wallet.debits.giveBack(me.accountId, id, body.idempotencyKey);
  }

  /** Recibo de prueba. Solo existe con el banco simulado. */
  @Post('debits/simulated')
  @Throttle(MONEY_THROTTLE)
  simulateDebit(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SimulatedDebitSchema) body: SimulatedDebit,
  ): Promise<Movement> {
    if (!this.wallet.ctx.bank.sandbox) throw new LumenError('NOT_FOUND');
    return this.wallet.debits.collect(me.accountId, body);
  }
}

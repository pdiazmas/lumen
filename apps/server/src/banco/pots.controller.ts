import {
  PotCreateSchema,
  PotMoveSchema,
  type Pot,
  type PotCreate,
  type PotList,
  type PotMove,
} from '@lumen/contracts';
import { Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam } from '../http/routes';
import { AllowClosed, AllowUnverified } from '../security/decorators';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

/** Huchas (BAN-13). */
@BancoRoutes('pots')
export class PotsController extends BancoEndpoints {
  @AllowUnverified()
  @AllowClosed()
  @Get()
  list(@CurrentPrincipal() me: Principal): Promise<PotList> {
    return this.wallet.pots.list(me.accountId);
  }

  @Post()
  @Throttle(MONEY_THROTTLE)
  create(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PotCreateSchema) body: PotCreate,
  ): Promise<Pot> {
    return this.wallet.pots.create(me.accountId, body);
  }

  @Post(':id/deposits')
  @Throttle(MONEY_THROTTLE)
  deposit(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(PotMoveSchema) body: PotMove,
  ): Promise<Pot> {
    return this.wallet.pots.move(me.accountId, id, body, 'in');
  }

  /** Sacar y cerrar solo devuelven dinero propio a la cuenta: no exigen estar verificado. */
  @AllowUnverified()
  @Post(':id/withdrawals')
  @Throttle(MONEY_THROTTLE)
  withdraw(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(PotMoveSchema) body: PotMove,
  ): Promise<Pot> {
    return this.wallet.pots.move(me.accountId, id, body, 'out');
  }

  @AllowUnverified()
  @AllowClosed()
  @Delete(':id')
  @HttpCode(204)
  @Throttle(MONEY_THROTTLE)
  close(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.wallet.pots.close(me.accountId, id);
  }
}

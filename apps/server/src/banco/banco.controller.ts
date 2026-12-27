import {
  BankAccountOpenSchema,
  LumenError,
  MoneyRequestCreateSchema,
  MoneyRequestPaySchema,
  MovementQuerySchema,
  PayeeQuerySchema,
  PaymentCreateSchema,
  TopupCreateSchema,
  type BankAccount,
  type BankAccountOpen,
  type BankStatus,
  type MoneyRequest,
  type MoneyRequestCreate,
  type MoneyRequestList,
  type MoneyRequestPay,
  type Movement,
  type MovementDetails,
  type MovementPage,
  type MovementQuery,
  type Payee,
  type PayeeQuery,
  type Payees,
  type PaymentCreate,
  type TopupCreate,
} from '@lumen/contracts';
import { Delete, Get, HttpCode, Post } from '@nestjs/common';
import { LaterFields } from '../http/later-fields';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowUnverified } from '../security/decorators';
import { ZodBody, ZodQuery } from '../security/validation';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';

const OPEN_THROTTLE = perHour(10);
/** Buscar destinatarios recorre el directorio (NUC-19). */
const SEARCH_THROTTLE = perHour(300);

/** Cuenta, movimientos, recargas y pagos entre personas (BAN-01, 02, 09, 11). */
@BancoRoutes()
export class BancoController extends BancoEndpoints {
  @AllowUnverified()
  @AllowClosed()
  @Get('account')
  @LaterFields('restricted')
  status(@CurrentPrincipal() me: Principal): Promise<BankStatus> {
    return this.wallet.accounts.status(me.accountId);
  }

  @AllowUnverified()
  @Post('account')
  @Throttle(OPEN_THROTTLE)
  open(
    @CurrentPrincipal() me: Principal,
    @ZodBody(BankAccountOpenSchema) body: BankAccountOpen,
  ): Promise<BankAccount> {
    return this.wallet.accounts.open(me.accountId, body);
  }

  @AllowUnverified()
  @Get('movements')
  movements(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(MovementQuerySchema) query: MovementQuery,
  ): Promise<MovementPage> {
    return this.wallet.movements.list(me.accountId, query);
  }

  @AllowUnverified()
  @Get('movements/:id')
  movement(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Movement> {
    return this.wallet.movements.get(me.accountId, id);
  }

  @AllowUnverified()
  @Get('movements/:id/details')
  movementDetails(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<MovementDetails> {
    return this.wallet.details.get(me.accountId, id);
  }

  @Post('topups')
  @Throttle(MONEY_THROTTLE)
  topup(
    @CurrentPrincipal() me: Principal,
    @ZodBody(TopupCreateSchema) body: TopupCreate,
  ): Promise<Movement> {
    // Recargar crea saldo sin cobrar a nadie: solo existe con el banco de pruebas.
    if (!this.wallet.ctx.bank.sandbox) throw new LumenError('NOT_FOUND');
    return this.wallet.payments.topup(me.accountId, body);
  }

  @Get('payees')
  @Throttle(SEARCH_THROTTLE)
  payees(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(PayeeQuerySchema) query: PayeeQuery,
  ): Promise<Payees> {
    return this.wallet.payments.payees(me.accountId, query.q);
  }

  @Get('payees/:id')
  @Throttle(SEARCH_THROTTLE)
  payee(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Payee> {
    return this.wallet.payments.payee(me.accountId, id);
  }

  @Post('payments')
  @Throttle(MONEY_THROTTLE)
  pay(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PaymentCreateSchema) body: PaymentCreate,
  ): Promise<Movement> {
    return this.wallet.payments.pay(me.accountId, body);
  }

  @AllowUnverified()
  @Get('requests')
  requests(@CurrentPrincipal() me: Principal): Promise<MoneyRequestList> {
    return this.wallet.requests.list(me.accountId);
  }

  @Post('requests')
  @Throttle(MONEY_THROTTLE)
  ask(
    @CurrentPrincipal() me: Principal,
    @ZodBody(MoneyRequestCreateSchema) body: MoneyRequestCreate,
  ): Promise<MoneyRequest> {
    return this.wallet.requests.create(me.accountId, body);
  }

  @Post('requests/:id/pay')
  @Throttle(MONEY_THROTTLE)
  payRequest(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(MoneyRequestPaySchema) body: MoneyRequestPay,
  ): Promise<Movement> {
    return this.wallet.requests.pay(me.accountId, id, body);
  }

  @AllowUnverified()
  @Post('requests/:id/decline')
  @HttpCode(204)
  decline(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.wallet.requests.decline(me.accountId, id);
  }

  @AllowUnverified()
  @Delete('requests/:id')
  @HttpCode(204)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.wallet.requests.cancel(me.accountId, id);
  }
}

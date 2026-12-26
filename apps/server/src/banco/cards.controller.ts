import {
  CARD_LIMIT_DEFAULT_CENTS,
  CardCreateSchema,
  CardPurchaseSchema,
  CardUpdateSchema,
  LumenError,
  PhysicalCardOrderSchema,
  type Card,
  type CardCreate,
  type CardDeclineList,
  type CardDetails,
  type CardList,
  type CardPurchase,
  type CardUpdate,
  type Movement,
  type PhysicalCardOrder,
} from '@lumen/contracts';
import type { Wallet } from '@lumen/wallet';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { RecentConfirmation } from '../security/confirmation.guard';
import { AllowUnverified, RecentlyConfirmed } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { MONEY_THROTTLE } from './limits';
import { BancoEndpoints, BancoRoutes } from './routes';
import { WALLET } from './tokens';

const ISSUE_THROTTLE = perHour(20);
/** Ver el número completo es raro: un límite muy bajo frena a quien robe una sesión. */
const DETAILS_THROTTLE = perHour(10);

/**
 * Lo que da más margen a una tarjeta: descongelarla o abrirle el cajero o el extranjero. Cerrarla no
 * espera a nada (R7A-01). Si lo da el límite depende del que tenga: lo mira `update`.
 */
function opensCard(body: unknown): boolean {
  const { success, data } = CardUpdateSchema.safeParse(body);
  if (!success) return false;
  return data.frozen === false || !!data.controls?.abroad || !!data.controls?.atm;
}

/** Tarjetas y sus controles (BAN-03 a BAN-06, BAN-42, BAN-44). */
@BancoRoutes('cards')
export class CardsController extends BancoEndpoints {
  constructor(
    @Inject(WALLET) wallet: Wallet,
    private readonly confirmation: RecentConfirmation,
  ) {
    super(wallet);
  }

  @AllowUnverified()
  @Get()
  list(@CurrentPrincipal() me: Principal): Promise<CardList> {
    return this.wallet.cards.list(me.accountId);
  }

  @Post()
  @Throttle(ISSUE_THROTTLE)
  create(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CardCreateSchema) body: CardCreate,
  ): Promise<Card> {
    return this.wallet.cards.create(me.accountId, body);
  }

  /** Llega a la dirección que se diga: una sesión robada no la pide a su casa (R7A-01). */
  @Post('physical')
  @RecentlyConfirmed()
  @Throttle(ISSUE_THROTTLE)
  orderPhysical(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PhysicalCardOrderSchema) body: PhysicalCardOrder,
  ): Promise<Card> {
    return this.wallet.cards.orderPhysical(me.accountId, body);
  }

  @AllowUnverified()
  @Get(':id')
  card(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Card> {
    return this.wallet.cards.get(me.accountId, id);
  }

  @AllowUnverified()
  @Put(':id')
  @RecentlyConfirmed(opensCard)
  @Throttle(MONEY_THROTTLE)
  async update(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CardUpdateSchema) body: CardUpdate,
  ): Promise<Card> {
    // Subir el límite por encima del de fábrica; bajarlo, aunque siga por encima, no (R8B-04).
    const limit = body.controls?.monthlyLimitCents ?? 0;
    if (limit > CARD_LIMIT_DEFAULT_CENTS) {
      const { controls } = await this.wallet.cards.get(me.accountId, id);
      if (limit > controls.monthlyLimitCents) await this.confirmation.require(me);
    }
    return this.wallet.cards.update(me.accountId, id, body);
  }

  /** Compras rechazadas con la tarjeta y su motivo. */
  @AllowUnverified()
  @Get(':id/declines')
  async declines(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<CardDeclineList> {
    return { declines: await this.wallet.cards.declines(me.accountId, id) };
  }

  @Post(':id/activation')
  @RecentlyConfirmed()
  @Throttle(ISSUE_THROTTLE)
  activate(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Card> {
    return this.wallet.cards.activate(me.accountId, id);
  }

  @AllowUnverified()
  @Delete(':id')
  @HttpCode(204)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.wallet.cards.cancel(me.accountId, id);
  }

  /** Número completo y código de seguridad. Ninguna respuesta del servidor se guarda en caché. */
  @Post(':id/details')
  @HttpCode(200)
  @RecentlyConfirmed()
  @Throttle(DETAILS_THROTTLE)
  details(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<CardDetails> {
    return this.wallet.cards.details(me.accountId, id);
  }

  /**
   * Compra simulada. Con una entidad real las compras llegan de la red de tarjetas, no de la app:
   * fuera del banco simulado esta ruta no existe.
   */
  @Post(':id/purchases')
  @Throttle(MONEY_THROTTLE)
  purchase(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CardPurchaseSchema) body: CardPurchase,
  ): Promise<Movement> {
    if (!this.wallet.ctx.bank.sandbox) throw new LumenError('NOT_FOUND');
    return this.wallet.cards.purchase(me.accountId, id, body);
  }
}

import type { Comida } from '@lumen/comida';
import {
  BookingDiscountSchema,
  ClaimAnswerSchema,
  DishAvailabilitySchema,
  DishInputSchema,
  LumenError,
  OwnedRestaurantInputSchema,
  ReviewReplySchema,
  VenuePauseSchema,
  type BookingDiscount,
  type ClaimAnswer,
  type DishAvailability,
  type DishInput,
  type OwnedDish,
  type OwnedRestaurant,
  type OwnedRestaurantInput,
  type OwnedRestaurantList,
  type RestaurantPanel,
  type ReviewReply,
  type Settlement,
  type SettlementList,
  type Venue,
  type VenuePause,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LaterFields } from '../http/later-fields';
import {
  CurrentPrincipal,
  IdParam,
  PillarRoute,
  ZodBody,
  perHour,
  type Principal,
} from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { isVerified } from '../http/ports';
import { COMIDA } from './tokens';

/** Abrir un restaurante lo pone a la vista de todos: muy pocas veces por hora. */
const OPEN_THROTTLE = perHour(5);
const MENU_THROTTLE = perHour(120);
const REPLY_THROTTLE = perHour(60);

/** Lo que la primera app no conoce del panel. */
const PANEL_LATER = [
  ...['paused', 'discountPercent', 'started', 'reason', 'refundCents', 'returnedCents'],
  ...['readyAt', 'underReview', 'orderedMode', 'orderedAt'],
];
/** Liquidar mueve dinero: pocas veces por hora. */
const SETTLE_THROTTLE = perHour(10);

/** El restaurante visto por quien lo gestiona: alta, carta, panel y respuestas (COM-28, EMP-03, EMP-05). */
@Controller('v1/comida/owner')
@PillarRoute('comida')
export class ComidaOwnerController {
  constructor(
    @Inject(COMIDA) private readonly comida: Comida,
    @Inject(IDENTITY) private readonly identity: Identity,
  ) {}

  @Get('restaurants')
  @LaterFields('paused')
  async list(@CurrentPrincipal() me: Principal): Promise<OwnedRestaurantList> {
    return { restaurants: await this.comida.owners.list(me.accountId) };
  }

  /** Solo una persona con la identidad verificada puede abrir un restaurante (NUC-06). */
  @Post('restaurants')
  @Throttle(OPEN_THROTTLE)
  async open(
    @CurrentPrincipal() me: Principal,
    @ZodBody(OwnedRestaurantInputSchema) body: OwnedRestaurantInput,
  ): Promise<OwnedRestaurant> {
    const verified = await isVerified(this.identity)(me.accountId);
    if (!verified) throw new LumenError('FORBIDDEN');
    return this.comida.owners.create(me.accountId, body);
  }

  @Get('restaurants/:id')
  @LaterFields(...PANEL_LATER)
  panel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<RestaurantPanel> {
    return this.comida.owners.panel(me.accountId, id);
  }

  @Get('restaurants/:id/settlements')
  @LaterFields('waiting', 'disputed')
  settlements(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<SettlementList> {
    return this.comida.settlements.list(me.accountId, id);
  }

  /** Cobra en la cuenta de Banco del dueño lo vendido y ya cerrado, sin la comisión (COM-29). */
  @Post('restaurants/:id/settlements')
  @Throttle(SETTLE_THROTTLE)
  settle(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Settlement> {
    return this.comida.settlements.settle(me.accountId, id);
  }

  @Post('restaurants/:id/dishes')
  @Throttle(MENU_THROTTLE)
  addDish(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DishInputSchema) body: DishInput,
  ): Promise<OwnedDish> {
    return this.comida.owners.addDish(me.accountId, id, body);
  }

  @Put('dishes/:id')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  updateDish(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DishInputSchema) body: DishInput,
  ): Promise<void> {
    return this.comida.owners.updateDish(me.accountId, id, body);
  }

  @Put('dishes/:id/availability')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  setAvailable(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DishAvailabilitySchema) body: DishAvailability,
  ): Promise<void> {
    return this.comida.owners.setDishAvailable(me.accountId, id, body.available);
  }

  /** El restaurante no puede prepararlo: se cancela y se devuelve entero al cliente. */
  @Post('orders/:id/rejection')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  rejectOrder(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.owners.rejectOrder(me.accountId, id);
  }

  /** Respuesta a una reclamación en revisión: devolver lo reclamado o dejarlo en manos de soporte (SEG-28). */
  @Post('orders/:id/claim')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  answerClaim(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ClaimAnswerSchema) body: ClaimAnswer,
  ): Promise<void> {
    return this.comida.owners.answerClaim(me.accountId, id, body);
  }

  @Put('reviews/:id/reply')
  @HttpCode(204)
  @Throttle(REPLY_THROTTLE)
  reply(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReplySchema) body: ReviewReply,
  ): Promise<void> {
    return this.comida.owners.reply(me.accountId, id, body.text);
  }

  /** Descuento en la carta para quien reserve por LUMEN (COM-19); 0 lo quita. */
  @Put('restaurants/:id/discount')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  setDiscount(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(BookingDiscountSchema) body: BookingDiscount,
  ): Promise<void> {
    return this.comida.owners.setBookingDiscount(me.accountId, id, body.percent);
  }

  /** La ficha entera, para corregirla: dirección, horario, envío, plazas… (COM-28). */
  @Get('restaurants/:id/venue')
  venue(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Venue> {
    return this.comida.owners.venue(me.accountId, id);
  }

  @Put('restaurants/:id/venue')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  setVenue(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(OwnedRestaurantInputSchema) body: OwnedRestaurantInput,
  ): Promise<void> {
    return this.comida.owners.setVenue(me.accountId, id, body);
  }

  /** Dejar de recibir pedidos un rato, o volver a recibirlos, sin tocar el horario. */
  @Put('restaurants/:id/pause')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  setPaused(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(VenuePauseSchema) body: VenuePause,
  ): Promise<void> {
    return this.comida.owners.setPaused(me.accountId, id, body.paused);
  }

  /** Cerrar el local para siempre: deja de verse y se cancelan sus reservas. */
  @Delete('restaurants/:id')
  @HttpCode(204)
  close(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.closeVenue(me.accountId, id);
  }

  @Delete('dishes/:id')
  @HttpCode(204)
  removeDish(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.owners.removeDish(me.accountId, id);
  }

  /** El restaurante no puede atender una reserva: se cancela y se avisa a quien reservó. */
  @Post('reservations/:id/cancellation')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  cancelBooking(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.owners.cancelBooking(me.accountId, id);
  }
}

import type { Comida } from '@lumen/comida';
import {
  AttendanceSchema,
  BookingDiscountSchema,
  ClaimAnswerSchema,
  DayBookingsQuerySchema,
  DishAvailabilitySchema,
  DishInputSchema,
  LumenError,
  OwnedRestaurantInputSchema,
  ReviewReplySchema,
  VenueOrdersQuerySchema,
  VenuePauseSchema,
  type Attendance,
  type BookingDiscount,
  type ClaimAnswer,
  type DayBookings,
  type DayBookingsQuery,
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
  type VenueOrders,
  type VenueOrdersQuery,
  type VenuePause,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Social } from '@lumen/social';
import { Controller, Delete, Get, HttpCode, Inject, Optional, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LaterFields } from '../http/later-fields';
import { isVerified } from '../http/ports';
import {
  CurrentPrincipal,
  IdParam,
  NeedsPillar,
  PillarRoute,
  ZodBody,
  ZodQuery,
  perHour,
  type Principal,
} from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { ReportForwarder } from '../moderation/forwarder';
import { WhilePaused } from '../security/decorators';
import { SOCIAL } from '../social/tokens';
import { COMIDA } from './tokens';

/** Abrir un restaurante lo pone a la vista de todos: muy pocas veces por hora. */
const OPEN_THROTTLE = perHour(5);
const MENU_THROTTLE = perHour(120);
const REPLY_THROTTLE = perHour(60);

/** Lo que la primera app no conoce del panel. */
const PANEL_LATER = [
  ...['paused', 'discountPercent', 'started', 'reason', 'refundCents', 'returnedCents'],
  ...['readyAt', 'underReview', 'orderedMode', 'orderedAt', 'complaint', 'bookingDays', 'verdict'],
  ...['pastTables', 'noShow'],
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
    private readonly reports: ReportForwarder,
    @Optional() @Inject(SOCIAL) private readonly social?: Social,
  ) {}

  /** Lo que se publica pasa por la revisión automática, que solo abre caso (TRV-07). */
  private async screen(accountId: string, targetId: string, texts: string[]): Promise<void> {
    const place = { origin: 'comida', target: 'local', targetId, accountId } as const;
    await this.reports.screen(place, texts.join('\n'));
  }

  @Get('restaurants')
  @WhilePaused()
  @LaterFields('paused', 'toPrepare', 'toAnswer')
  async list(@CurrentPrincipal() me: Principal): Promise<OwnedRestaurantList> {
    return { restaurants: await this.comida.owners.list(me.accountId) };
  }

  /**
   * Solo una persona con la identidad verificada puede abrir un restaurante, y diciendo quién vende:
   * razón social, NIF, contacto y registro sanitario (NUC-06).
   */
  @Post('restaurants')
  @Throttle(OPEN_THROTTLE)
  async open(
    @CurrentPrincipal() me: Principal,
    @ZodBody(OwnedRestaurantInputSchema) body: OwnedRestaurantInput,
  ): Promise<OwnedRestaurant> {
    const verified = await isVerified(this.identity)(me.accountId);
    if (!verified) throw new LumenError('FORBIDDEN');
    if (!body.business) throw new LumenError('VALIDATION_FAILED');
    const created = await this.comida.owners.create(me.accountId, body);
    await this.screen(me.accountId, created.id, [body.name, body.address, body.description]);
    return created;
  }

  @Get('restaurants/:id')
  @WhilePaused()
  @LaterFields(...PANEL_LATER)
  panel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<RestaurantPanel> {
    return this.comida.panel.of(me.accountId, id);
  }

  /** Los pedidos de siempre, por páginas: qué llevaba cada uno y qué se devolvió. */
  @Get('restaurants/:id/orders')
  @WhilePaused()
  orders(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(VenueOrdersQuerySchema) { before }: VenueOrdersQuery,
  ): Promise<VenueOrders> {
    return this.comida.panel.orders(me.accountId, id, before);
  }

  /** Las mesas de un día: las que el panel no trae. */
  @Get('restaurants/:id/bookings')
  @WhilePaused()
  @LaterFields('noShow')
  bookings(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(DayBookingsQuerySchema) { date }: DayBookingsQuery,
  ): Promise<DayBookings> {
    return this.comida.panel.dayBookings(me.accountId, id, date);
  }

  @Get('restaurants/:id/settlements')
  @LaterFields('waiting', 'disputed', 'shippingCents', 'restaurantName', 'more', 'next')
  settlements(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(VenueOrdersQuerySchema) { before }: VenueOrdersQuery,
  ): Promise<SettlementList> {
    return this.comida.settlements.list(me.accountId, id, before);
  }

  /** Cobra en la cuenta de Banco del dueño lo vendido y ya cerrado, sin la comisión (COM-29). */
  @Post('restaurants/:id/settlements')
  @LaterFields('shippingCents')
  @NeedsPillar('banco')
  @Throttle(SETTLE_THROTTLE)
  settle(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Settlement> {
    return this.comida.settlements.settle(me.accountId, id);
  }

  @Post('restaurants/:id/dishes')
  @Throttle(MENU_THROTTLE)
  async addDish(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DishInputSchema) body: DishInput,
  ): Promise<OwnedDish> {
    const added = await this.comida.owners.addDish(me.accountId, id, body);
    await this.screen(me.accountId, id, [body.name, body.description, body.section]);
    return added;
  }

  @Put('dishes/:id')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  async updateDish(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(DishInputSchema) body: DishInput,
  ): Promise<void> {
    const restaurantId = await this.comida.owners.updateDish(me.accountId, id, body);
    await this.screen(me.accountId, restaurantId, [body.name, body.description, body.section]);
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
  @WhilePaused()
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  rejectOrder(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.owners.rejectOrder(me.accountId, id);
  }

  /** Respuesta a una reclamación en revisión: devolver lo reclamado o dejarlo en manos de soporte (SEG-28). */
  @Post('orders/:id/claim')
  @WhilePaused()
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
  async reply(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReplySchema) body: ReviewReply,
  ): Promise<void> {
    const { accountId } = me;
    await this.comida.owners.reply(
      accountId,
      id,
      body.text,
      body.seen ? new Date(body.seen) : undefined,
    );
    const reply = { origin: 'comida', target: 'respuesta', targetId: id, accountId } as const;
    await this.reports.screen(reply, body.text);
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
  @LaterFields('business')
  venue(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Venue> {
    return this.comida.owners.venue(me.accountId, id);
  }

  @Put('restaurants/:id/venue')
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  async setVenue(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(OwnedRestaurantInputSchema) body: OwnedRestaurantInput,
  ): Promise<void> {
    await this.comida.owners.setVenue(me.accountId, id, body);
    await this.screen(me.accountId, id, [body.name, body.address, body.description]);
    // Las publicaciones que lo etiquetan guardan su nombre.
    await this.social?.posts.renameTag({ kind: 'restaurante', id, label: body.name });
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
  @WhilePaused()
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  cancelBooking(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.owners.cancelBooking(me.accountId, id);
  }

  /** Quien reservó no se presentó, o sí: se puede corregir durante un día. */
  @Put('reservations/:id/attendance')
  @WhilePaused()
  @HttpCode(204)
  @Throttle(MENU_THROTTLE)
  setAttendance(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(AttendanceSchema) { came }: Attendance,
  ): Promise<void> {
    return this.comida.owners.setAttendance(me.accountId, id, came);
  }
}

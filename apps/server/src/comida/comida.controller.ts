import type { Comida } from '@lumen/comida';
import {
  AddressInputSchema,
  AvailabilityQuerySchema,
  OrderCancelSchema,
  OrderCreateSchema,
  OrderIssueInputSchema,
  OrderListQuerySchema,
  FoodListInputSchema,
  FoodListSharingSchema,
  ReservationCreateSchema,
  ReservationUpdateSchema,
  WaitlistJoinSchema,
  RestaurantQuerySchema,
  ReviewInputSchema,
  ReviewListQuerySchema,
  ReviewReportSchema,
  type Availability,
  type AvailabilityQuery,
  type OrderIssueInput,
  type FoodListDetail,
  type FoodListInput,
  type FoodLists,
  type FoodListSharing,
  type Reservation,
  type ReservationCreate,
  type ReservationList,
  type ReservationUpdate,
  type Waitlist,
  type WaitlistJoin,
  type ReviewInput,
  type ReviewList,
  type ReviewListQuery,
  type ReviewReport,
  type Address,
  type AddressInput,
  type AddressList,
  type Order,
  type OrderCancel,
  type OrderCreate,
  type OrderList,
  type OrderListQuery,
  type Restaurant,
  type RestaurantList,
  type RestaurantQuery,
  type SellerIdentity,
  type PlacedPurchase,
} from '@lumen/contracts';
import { Controller, Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { LaterFields } from '../http/later-fields';
import { Throttle } from '@nestjs/throttler';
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
import { WhilePaused } from '../security/decorators';
import { ReportForwarder } from '../moderation/forwarder';
import { COMIDA } from './tokens';

/** Pedir mueve dinero: un límite bajo frena pruebas automáticas y errores en bucle. */
const ORDER_THROTTLE = perHour(30);
const ADDRESS_THROTTLE = perHour(60);
const RESERVATION_THROTTLE = perHour(30);
const LIST_THROTTLE = perHour(120);
/** Buscar y explorar locales: de sobra para una persona, corto para quien rastrea el catálogo. */
const SEARCH_THROTTLE = perHour(900);
const REVIEW_THROTTLE = perHour(20);
const REPORT_THROTTLE = perHour(20);
/** Reclamar devuelve dinero: pocas por hora. */
const ISSUE_THROTTLE = perHour(10);
/** Lo que la primera app no conoce de un pedido. */
const ORDER_LATER = [
  'answer',
  'cuisine',
  'allergens',
  'traces',
  'venueAddress',
  'venueListed',
  'reviewed',
];
/** Lo que la primera app no conoce de las reseñas. */
const REVIEW_LATER = ['from', 'next'];

/**
 * Restaurantes, carta, direcciones, pedidos, incidencias, favoritos, reseñas y reservas (COM-02, 04,
 * 06, 07, 10 a 12, 18, 23, 24, 26, 31 a 33, 38). Con Comida en pausa no se pide ni se reserva, pero lo
 * que ya se ha pagado o reservado se sigue viendo, cancelando y reclamando (D-233).
 */
@Controller('v1/comida')
@LaterFields('opensAt', 'where')
@PillarRoute('comida')
export class ComidaController {
  constructor(
    @Inject(COMIDA) private readonly comida: Comida,
    private readonly reports: ReportForwarder,
  ) {}

  @Get('restaurants')
  @Throttle(SEARCH_THROTTLE)
  async restaurants(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(RestaurantQuerySchema) query: RestaurantQuery,
  ): Promise<RestaurantList> {
    return { restaurants: await this.comida.restaurants.list(query, me.accountId) };
  }

  @Get('favorites')
  async favorites(@CurrentPrincipal() me: Principal): Promise<RestaurantList> {
    return { restaurants: await this.comida.restaurants.favorites(me.accountId) };
  }

  @Get('restaurants/:id')
  @LaterFields('mine')
  restaurant(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Restaurant> {
    return this.comida.restaurants.get(id, me.accountId);
  }

  @Put('restaurants/:id/favorite')
  @HttpCode(204)
  favorite(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.restaurants.setFavorite(me.accountId, id, true);
  }

  @Delete('restaurants/:id/favorite')
  @HttpCode(204)
  unfavorite(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.restaurants.setFavorite(me.accountId, id, false);
  }

  @Get('restaurants/:id/reviews')
  @LaterFields(...REVIEW_LATER)
  reviews(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(ReviewListQuerySchema) query: ReviewListQuery,
  ): Promise<ReviewList> {
    return this.comida.reviews.list(id, me.accountId, query);
  }

  @Put('restaurants/:id/review')
  @LaterFields(...REVIEW_LATER)
  @Throttle(REVIEW_THROTTLE)
  review(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewInputSchema) body: ReviewInput,
  ): Promise<ReviewList> {
    return this.saveReview(me.accountId, id, body);
  }

  /** Guarda y pasa el texto por la revisión automática, que solo abre caso (TRV-07). */
  private async saveReview(accountId: string, id: string, body: ReviewInput): Promise<ReviewList> {
    const saved = await this.comida.reviews.save(accountId, id, body);
    const targetId = saved.reviews.find((review) => review.mine)!.id;
    await this.reports.screen(
      { origin: 'comida', target: 'resena', targetId, accountId },
      body.text,
    );
    return saved;
  }

  @Delete('restaurants/:id/review')
  @HttpCode(204)
  removeReview(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.reviews.remove(me.accountId, id);
  }

  /** Denuncia de una reseña: va a la cola común de moderación (TRV-22, MED-07). */
  @Post('reviews/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportReview(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReportSchema) body: ReviewReport,
  ): Promise<void> {
    return this.report('resena', me, id, body);
  }

  /** La respuesta del restaurante es de otra persona que la reseña: se denuncia y se retira sola. */
  @Post('reviews/:id/reply/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportReply(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReportSchema) body: ReviewReport,
  ): Promise<void> {
    return this.report('respuesta', me, id, body);
  }

  /** Un restaurante entero, con su carta: el caso va sobre la cuenta de quien lo lleva. */
  @Post('restaurants/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportVenue(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReportSchema) body: ReviewReport,
  ): Promise<void> {
    return this.report('local', me, id, body);
  }

  /** Una lista que ha compartido otra persona. */
  @Post('lists/:id/report')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  reportList(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReviewReportSchema) body: ReviewReport,
  ): Promise<void> {
    return this.report('lista', me, id, body);
  }

  private async report(
    target: 'resena' | 'respuesta' | 'local' | 'lista',
    { accountId }: Principal,
    targetId: string,
    body: ReviewReport,
  ): Promise<void> {
    const said = await this.comida.moderation.reported(target, accountId, targetId);
    await this.reports.reportSaid({ origin: 'comida', target, targetId }, said, accountId, body);
  }

  /** Quién vende: se enseña antes de pagar (NUC-06). */
  @Get('restaurants/:id/business')
  business(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SellerIdentity> {
    return this.comida.restaurants.seller(id, me.accountId);
  }

  @Get('restaurants/:id/availability')
  @LaterFields('seats', 'restaurantName')
  availability(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(AvailabilityQuerySchema) query: AvailabilityQuery,
  ): Promise<Availability> {
    // Al cambiar una reserva, su propia mesa cuenta como libre.
    const own = query.reservation && { ownerId: me.accountId, reservationId: query.reservation };
    return this.comida.reservations.availability(id, query.date, query.party, own || undefined);
  }

  @Get('reservations')
  @WhilePaused()
  @LaterFields('byVenue', 'noShow')
  async reservations(@CurrentPrincipal() me: Principal): Promise<ReservationList> {
    return { reservations: await this.comida.reservations.list(me.accountId) };
  }

  @Post('reservations')
  @Throttle(RESERVATION_THROTTLE)
  reserve(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ReservationCreateSchema) body: ReservationCreate,
  ): Promise<Reservation> {
    return this.comida.reservations.create(me.accountId, body);
  }

  @Put('reservations/:id')
  @Throttle(RESERVATION_THROTTLE)
  changeReservation(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ReservationUpdateSchema) body: ReservationUpdate,
  ): Promise<Reservation> {
    return this.comida.reservations.update(me.accountId, id, body);
  }

  @Post('reservations/:id/cancellation')
  @WhilePaused()
  @LaterFields('byVenue', 'noShow')
  @HttpCode(200)
  @Throttle(RESERVATION_THROTTLE)
  cancelReservation(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<Reservation> {
    return this.comida.reservations.cancel(me.accountId, id);
  }

  /** Listas propias de restaurantes (COM-07). */
  @Get('lists')
  async lists(@CurrentPrincipal() me: Principal): Promise<FoodLists> {
    return { lists: await this.comida.lists.list(me.accountId) };
  }

  @Post('lists')
  @HttpCode(200)
  @Throttle(LIST_THROTTLE)
  async createList(
    @CurrentPrincipal() me: Principal,
    @ZodBody(FoodListInputSchema) body: FoodListInput,
  ): Promise<FoodLists> {
    return { lists: await this.comida.lists.create(me.accountId, body.name) };
  }

  /** La lista con sus locales: propia o, si está compartida, de quien pasó el enlace. */
  @Get('lists/:id')
  list(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<FoodListDetail> {
    return this.comida.lists.get(me.accountId, id);
  }

  @Delete('lists/:id')
  @HttpCode(204)
  removeList(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.lists.remove(me.accountId, id);
  }

  @Put('lists/:id/sharing')
  @HttpCode(204)
  @Throttle(LIST_THROTTLE)
  async shareList(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(FoodListSharingSchema) body: FoodListSharing,
  ): Promise<void> {
    const { accountId } = me;
    await this.comida.lists.setShared(accountId, id, body.shared);
    if (!body.shared) return;
    const { name } = await this.comida.lists.get(accountId, id);
    await this.reports.screen({ origin: 'comida', target: 'lista', targetId: id, accountId }, name);
  }

  @Put('lists/:id/restaurants/:restaurantId')
  @HttpCode(204)
  @Throttle(LIST_THROTTLE)
  addToList(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @IdParam('restaurantId') restaurantId: string,
  ): Promise<void> {
    return this.comida.lists.setItem(me.accountId, id, restaurantId, true);
  }

  @Delete('lists/:id/restaurants/:restaurantId')
  @HttpCode(204)
  removeFromList(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @IdParam('restaurantId') restaurantId: string,
  ): Promise<void> {
    return this.comida.lists.setItem(me.accountId, id, restaurantId, false);
  }

  /** Lista de espera de horas llenas (COM-31). */
  @Get('waitlist')
  async waitlist(@CurrentPrincipal() me: Principal): Promise<Waitlist> {
    return { entries: await this.comida.waitlist.list(me.accountId) };
  }

  @Post('waitlist')
  @HttpCode(200)
  @Throttle(RESERVATION_THROTTLE)
  async joinWaitlist(
    @CurrentPrincipal() me: Principal,
    @ZodBody(WaitlistJoinSchema) body: WaitlistJoin,
  ): Promise<Waitlist> {
    return { entries: await this.comida.waitlist.join(me.accountId, body) };
  }

  @Delete('waitlist/:id')
  @HttpCode(204)
  leaveWaitlist(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.waitlist.leave(me.accountId, id);
  }

  @Get('addresses')
  async addresses(@CurrentPrincipal() me: Principal): Promise<AddressList> {
    return { addresses: await this.comida.addresses.list(me.accountId) };
  }

  @Post('addresses')
  @Throttle(ADDRESS_THROTTLE)
  addAddress(
    @CurrentPrincipal() me: Principal,
    @ZodBody(AddressInputSchema) body: AddressInput,
  ): Promise<Address> {
    return this.comida.addresses.add(me.accountId, body);
  }

  @Delete('addresses/:id')
  @HttpCode(204)
  removeAddress(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.addresses.remove(me.accountId, id);
  }

  @Get('orders')
  @WhilePaused()
  @LaterFields(...ORDER_LATER)
  async orders(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(OrderListQuerySchema) { limit, before }: OrderListQuery,
  ): Promise<OrderList> {
    return { orders: await this.comida.orders.list(me.accountId, limit, before) };
  }

  @Post('orders')
  @LaterFields(...ORDER_LATER)
  @NeedsPillar('banco')
  @Throttle(ORDER_THROTTLE)
  order(
    @CurrentPrincipal() me: Principal,
    @ZodBody(OrderCreateSchema) body: OrderCreate,
  ): Promise<Order> {
    return this.comida.orders.create(me.accountId, body);
  }

  /** Lo que se hizo con la clave de una compra que se quedó sin respuesta (R9B-01). */
  @Get('purchases/:key')
  @WhilePaused()
  async placed(
    @CurrentPrincipal() me: Principal,
    @IdParam('key') key: string,
  ): Promise<PlacedPurchase> {
    return { orderIds: await this.comida.orders.placedWith(me.accountId, key) };
  }

  @Get('orders/:id')
  @WhilePaused()
  @LaterFields(...ORDER_LATER)
  getOrder(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Order> {
    return this.comida.orders.get(me.accountId, id);
  }

  @Post('orders/:id/cancellation')
  @WhilePaused()
  @LaterFields(...ORDER_LATER)
  @HttpCode(200)
  @Throttle(ORDER_THROTTLE)
  cancel(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(OrderCancelSchema.default({})) body: OrderCancel,
  ): Promise<Order> {
    return this.comida.orders.cancel(me.accountId, id, body.expectedRefundCents);
  }

  @Post('orders/:id/issue')
  @WhilePaused()
  @LaterFields(...ORDER_LATER)
  @HttpCode(200)
  @Throttle(ISSUE_THROTTLE)
  claim(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(OrderIssueInputSchema) body: OrderIssueInput,
  ): Promise<Order> {
    return this.comida.claims.report(me.accountId, id, body);
  }
}

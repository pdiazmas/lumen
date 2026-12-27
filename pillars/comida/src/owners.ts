import { createHash } from 'node:crypto';
import {
  LumenError,
  MENU_DISHES_MAX,
  OWNED_RESTAURANTS_MAX,
  PANEL_GAPS,
  RESERVATION_TABLE_MINUTES,
  type BookingDay,
  type ClaimAnswer,
  type DayBookings,
  type DishInput,
  type KitchenOrder,
  type OwnedDish,
  type OwnedRestaurant,
  type OwnedRestaurantInput,
  type PanelGap,
  type RestaurantPanel,
  type TableBooking,
  type Venue,
  type VenueOrders,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  sql,
  sum,
  type SQL,
} from 'drizzle-orm';
import { lockAccount, type ComidaContext, type ComidaDb, type ComidaTx } from './context';
import { DAY_MS, clockMinutes, clockText, localNow, startOfDay, type LocalNow } from './localtime';
import { isUpcoming, upcomingFrom, type ReservationService } from './reservations';
import { takesOrders, type RestaurantRow } from './restaurants';
import type { OrderService } from './orders';
import type { ReviewService } from './reviews';
import { EARNED, earnedCents } from './settlements';
import {
  dishes,
  issues,
  orderItems,
  orders,
  reservations,
  restaurants,
  reviews,
  waitlist,
} from './schema';
import { rejectable, statusOf, timeline } from './timeline';

/** Mesas que trae el panel, por días enteros: las de los demás días se piden al abrirlos. */
const PANEL_TABLES = 200;
/** Pedidos de cada página del historial. */
const HISTORY_ROWS = 30;
/** Pedidos sin cancelar de un día en los que se buscan los que hay que preparar. */
const KITCHEN_ROWS = 2000;
/** De los pedidos que ya no hay que preparar, los últimos. */
const FINISHED_SHOWN = 10;
/** Guardar lo mismo dos veces en este tiempo es un reintento, no otro igual. */
const RETRY_MS = 2 * 60_000;

/** Une las partes de un grupo sin dar su identificador, que es la llave de su enlace. */
function groupTag(groupId: string): string {
  const hash = createHash('sha256').update(groupId).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

/** Lo que se guarda de un local a partir de su formulario. */
const venueColumns = (input: OwnedRestaurantInput) => ({
  ...input,
  opensAt: clockMinutes(input.opensAt),
  closesAt: clockMinutes(input.closesAt),
});

/**
 * El restaurante visto por quien lo gestiona (COM-28, EMP-03, EMP-05): darlo de alta, su carta, los
 * pedidos y reservas que le llegan y responder a las reseñas. De sus clientes solo ve lo que hace
 * falta para cocinar y sentar: nunca quién es cada uno.
 */
export class OwnerService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly reviewService: ReviewService,
    private readonly orderService: OrderService,
    private readonly reservationService: ReservationService,
  ) {}

  /** `true` si la cuenta gestiona ese restaurante; lo usan otros pilares a través del servidor. */
  async owns(ownerId: string, restaurantId: string): Promise<boolean> {
    return !!(await this.find(ownerId, restaurantId));
  }

  /** Con `closed`, también si ya cerró para siempre: sus cobros se siguen pudiendo mirar. */
  private async find(
    ownerId: string,
    restaurantId: string,
    closed = false,
  ): Promise<RestaurantRow | undefined> {
    const [row] = await this.ctx.db
      .select()
      .from(restaurants)
      .where(
        and(
          eq(restaurants.id, restaurantId),
          eq(restaurants.ownerId, ownerId),
          closed ? undefined : restaurants.active,
        ),
      );
    return row;
  }

  /** Lo ajeno responde igual que lo que no existe. */
  async owned(ownerId: string, restaurantId: string, closed = false): Promise<RestaurantRow> {
    const row = await this.find(ownerId, restaurantId, closed);
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async cards(rows: RestaurantRow[]): Promise<OwnedRestaurant[]> {
    const ratings = await this.reviewService.summaries(rows.map((row) => row.id));
    const now = this.ctx.clock.now();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      open: !row.removedAt && takesOrders(row, now),
      rating: ratings.get(row.id) ?? null,
      bookingDiscountPercent: row.bookingDiscount,
      opensAt: clockText(row.opensAt),
      closesAt: clockText(row.closesAt),
      ...(row.paused ? { paused: true as const } : {}),
    }));
  }

  async list(ownerId: string): Promise<OwnedRestaurant[]> {
    const rows = await this.ctx.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), restaurants.active))
      .orderBy(asc(restaurants.id));
    const work = await this.work(rows.map((row) => row.id));
    return (await this.cards(rows)).map((card) => ({ ...card, ...work(card.id) }));
  }

  /** Lo que espera en cada local: con varios, dice en cuál hay que entrar (R6A-08). */
  private async work(ids: string[]) {
    const now = this.ctx.clock.now();
    const [recent, claims] = await Promise.all([
      this.ctx.db
        .select()
        .from(orders)
        .where(
          and(
            inArray(orders.restaurantId, ids),
            isNull(orders.cancelledAt),
            gte(orders.createdAt, new Date(now.getTime() - DAY_MS)),
          ),
        ),
      this.ctx.db
        .select({ id: orders.restaurantId })
        .from(issues)
        .innerJoin(orders, eq(orders.id, issues.orderId))
        .where(and(eq(issues.status, 'revision'), inArray(orders.restaurantId, ids))),
    ]);
    const cooking = recent.filter((row) => rejectable(row, now));
    return (id: string) => {
      const toPrepare = cooking.filter((row) => row.restaurantId === id).length;
      const toAnswer = claims.filter((claim) => claim.id === id).length;
      return { ...(toPrepare ? { toPrepare } : {}), ...(toAnswer ? { toAnswer } : {}) };
    };
  }

  async create(ownerId: string, input: OwnedRestaurantInput): Promise<OwnedRestaurant> {
    const now = this.ctx.clock.now().getTime();
    const id = await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      const mine = await tx
        .select({ id: restaurants.id, name: restaurants.name, address: restaurants.address })
        .from(restaurants)
        .where(and(eq(restaurants.ownerId, ownerId), restaurants.active));
      // El mismo local recién dado de alta: se perdió la respuesta y se ha vuelto a mandar.
      const again = mine.find(
        (venue) =>
          venue.name === input.name &&
          venue.address === input.address &&
          venue.id > uuidv7(now - RETRY_MS),
      );
      if (again) return again.id;
      if (mine.length >= OWNED_RESTAURANTS_MAX) throw new LumenError('CONFLICT');
      const [{ last } = { last: 0 }] = await tx
        .select({ last: max(restaurants.position) })
        .from(restaurants);
      const created = uuidv7(now);
      await tx
        .insert(restaurants)
        .values({ ...venueColumns(input), id: created, ownerId, position: (last ?? 0) + 1 });
      return created;
    });
    return (await this.cards([await this.owned(ownerId, id)]))[0]!;
  }

  /** Los datos del local, para corregirlos. */
  async venue(ownerId: string, restaurantId: string): Promise<Venue> {
    const row = await this.owned(ownerId, restaurantId);
    return {
      name: row.name,
      cuisine: row.cuisine,
      priceLevel: row.priceLevel,
      description: row.description,
      address: row.address,
      prepMinutes: row.prepMinutes,
      delivery: row.delivery,
      pickup: row.pickup,
      deliveryFeeCents: row.deliveryFeeCents,
      opensAt: clockText(row.opensAt),
      closesAt: clockText(row.closesAt),
      seats: row.seats,
    };
  }

  /**
   * Corrige los datos del local (COM-28). Valen desde ya para lo nuevo: los pedidos hechos guardan
   * los suyos y las reservas confirmadas siguen en pie aunque cambien el horario o las plazas.
   */
  async setVenue(
    ownerId: string,
    restaurantId: string,
    input: OwnedRestaurantInput,
  ): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db
      .update(restaurants)
      .set(venueColumns(input))
      .where(eq(restaurants.id, restaurantId));
  }

  /** En pausa no entran pedidos nuevos; los que ya están se terminan y las reservas siguen. */
  async setPaused(ownerId: string, restaurantId: string, paused: boolean): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db.update(restaurants).set({ paused }).where(eq(restaurants.id, restaurantId));
  }

  /**
   * Cierra el local para siempre: deja de salir, se anulan las mesas que vienen y nadie sigue
   * esperando sitio. `check` mira que no quede dinero por liquidar con el local bloqueado: un pedido
   * que se está pagando o ya ha entrado, o encuentra el local cerrado y se devuelve.
   */
  async close(
    ownerId: string,
    restaurantId: string,
    check: (tx: ComidaTx) => Promise<void>,
  ): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.retire([restaurantId], check);
  }

  private async retire(ids: string[], check?: (tx: ComidaTx) => Promise<void>): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const venues = inArray(restaurants.id, ids);
      await tx
        .select({ id: restaurants.id })
        .from(restaurants)
        .where(venues)
        .orderBy(restaurants.id)
        .for('update');
      await check?.(tx);
      await tx.update(restaurants).set({ active: false }).where(venues);
      // En la misma escritura: a medias quedaría una mesa confirmada en un local cerrado (R3B-06).
      await tx.delete(waitlist).where(inArray(waitlist.restaurantId, ids));
      for (const id of ids) await this.reservationService.cancelByVenue(id, undefined, tx);
      // Nadie las vería ni podría borrarlas: como si las borrara quien las escribió (R5A-11).
      await tx
        .update(reviews)
        .set({ text: '', reply: null, deletedAt: this.ctx.clock.now() })
        .where(
          and(
            inArray(reviews.restaurantId, ids),
            isNull(reviews.deletedAt),
            isNull(reviews.removedAt),
          ),
        );
    });
  }

  /** Anula una reserva que el local no puede atender; quien la hizo lo ve en sus avisos. */
  async cancelBooking(ownerId: string, reservationId: string): Promise<void> {
    const [booking] = await this.ctx.db
      .select({ restaurantId: reservations.restaurantId })
      .from(reservations)
      .where(eq(reservations.id, reservationId));
    if (!booking) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, booking.restaurantId);
    const gone = await this.reservationService.cancelByVenue(booking.restaurantId, reservationId);
    if (!gone) throw new LumenError('CONFLICT');
  }

  /** Con la carta llena no cabe otro plato a la venta; los retirados no cuentan. */
  private async assertRoom(db: ComidaDb | ComidaTx, restaurantId: string): Promise<void> {
    const onSale = await db.$count(
      dishes,
      and(eq(dishes.restaurantId, restaurantId), dishes.available),
    );
    if (onSale >= MENU_DISHES_MAX) throw new LumenError('CONFLICT');
  }

  async addDish(ownerId: string, restaurantId: string, input: DishInput): Promise<OwnedDish> {
    await this.owned(ownerId, restaurantId);
    const now = this.ctx.clock.now();
    const dish = await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      // El mismo plato recién añadido: se perdió la respuesta y se ha vuelto a guardar.
      const [again] = await tx
        .select()
        .from(dishes)
        .where(
          and(
            eq(dishes.restaurantId, restaurantId),
            eq(dishes.name, input.name),
            eq(dishes.section, input.section),
            eq(dishes.priceCents, input.priceCents),
            dishes.available,
            gt(dishes.id, uuidv7(now.getTime() - RETRY_MS)),
          ),
        );
      if (again) return { ...input, id: again.id };
      await this.assertRoom(tx, restaurantId);
      const [{ last } = { last: 0 }] = await tx
        .select({ last: max(dishes.position) })
        .from(dishes)
        .where(eq(dishes.restaurantId, restaurantId));
      const id = uuidv7(now.getTime());
      await tx.insert(dishes).values({ ...input, id, restaurantId, position: (last ?? 0) + 1 });
      return { ...input, id };
    });
    return { ...dish, available: true };
  }

  /** El descuento por reservar vale para las reservas que se hagan desde ahora (COM-19). */
  async setBookingDiscount(ownerId: string, restaurantId: string, percent: number): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db
      .update(restaurants)
      .set({ bookingDiscount: percent })
      .where(eq(restaurants.id, restaurantId));
  }

  /** El plato, solo si es de un restaurante de quien pregunta. */
  private async ownDish(ownerId: string, dishId: string): Promise<string> {
    const [dish] = await this.ctx.db
      .select({ restaurantId: dishes.restaurantId })
      .from(dishes)
      .where(eq(dishes.id, dishId));
    if (!dish) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, dish.restaurantId);
    return dish.restaurantId;
  }

  /** Quitar un plato de la venta no lo borra: los pedidos ya hechos lo siguen nombrando. */
  async setDishAvailable(ownerId: string, dishId: string, available: boolean): Promise<void> {
    const restaurantId = await this.ownDish(ownerId, dishId);
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      if (available) await this.assertRoom(tx, restaurantId);
      await tx.update(dishes).set({ available }).where(eq(dishes.id, dishId));
    });
  }

  /** Lo borra de la carta para siempre; los pedidos ya hechos guardan su nombre y su precio. */
  async removeDish(ownerId: string, dishId: string): Promise<void> {
    await this.ownDish(ownerId, dishId);
    await this.ctx.db.delete(dishes).where(eq(dishes.id, dishId));
  }

  /**
   * Corregir un plato: nombre, precio, sección y alérgenos. Los pedidos ya hechos guardan el
   * nombre y el precio que tenía al pedirse, así que no cambian. Devuelve de qué restaurante es.
   */
  async updateDish(ownerId: string, dishId: string, input: DishInput): Promise<string> {
    const restaurantId = await this.ownDish(ownerId, dishId);
    await this.ctx.db.update(dishes).set(input).where(eq(dishes.id, dishId));
    return restaurantId;
  }

  private async menu(restaurantId: string): Promise<OwnedDish[]> {
    const rows = await this.ctx.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, restaurantId))
      .orderBy(asc(dishes.position));
    return rows.map(
      ({ restaurantId: _restaurant, position: _position, plain: _plain, ...dish }) => dish,
    );
  }

  /**
   * Pedidos y ventas desde la medianoche del restaurante. Se cuentan aparte de la lista del panel,
   * que solo trae los últimos: en un día con muchos pedidos las cifras no se quedan cortas (EST-51).
   */
  private async today(restaurantId: string, now: Date) {
    const [row] = await this.ctx.db
      .select({
        orders: count(),
        cents: sum(EARNED),
      })
      .from(orders)
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          isNull(orders.cancelledAt),
          gte(orders.createdAt, startOfDay(now)),
        ),
      );
    return { ordersToday: row?.orders ?? 0, salesTodayCents: Number(row?.cents ?? 0) };
  }

  /**
   * Los pedidos de la cocina en el último día: primero todos los que hay que preparar, del que más
   * lleva esperando al último; luego los que ya han salido o esperan a que los recojan (R6A-01), y
   * después los últimos terminados o cancelados por el cliente. Los
   * cancelados se piden aparte: no pueden quitarle el sitio a ninguno que haya que hacer (R4A-01).
   */
  private async kitchen(restaurantId: string, now: Date): Promise<KitchenOrder[]> {
    const lastDay = (which: SQL, limit: number) =>
      this.ctx.db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            which,
            gte(orders.createdAt, new Date(now.getTime() - DAY_MS)),
          ),
        )
        .orderBy(desc(orders.id))
        .limit(limit);
    const [live, cancelled] = await Promise.all([
      lastDay(isNull(orders.cancelledAt), KITCHEN_ROWS),
      lastDay(and(isNotNull(orders.cancelledAt), eq(orders.rejected, false))!, FINISHED_SHOWN),
    ]);
    const finished = (row: (typeof live)[number]) => statusOf(row, now) === 'entregado';
    const running = live.filter((row) => !finished(row)).reverse();
    return this.kitchenView([
      ...running.filter((row) => rejectable(row, now)),
      ...running.filter((row) => !rejectable(row, now)),
      ...[...live.filter(finished), ...cancelled]
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, FINISHED_SHOWN),
    ]);
  }

  /** Todos los pedidos del restaurante propio, del último al primero, por páginas (R6A-03). */
  async orders(ownerId: string, restaurantId: string, before?: string): Promise<VenueOrders> {
    await this.owned(ownerId, restaurantId);
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.restaurantId, restaurantId), before ? lt(orders.id, before) : undefined))
      .orderBy(desc(orders.id))
      .limit(HISTORY_ROWS + 1);
    const page = rows.slice(0, HISTORY_ROWS);
    return {
      orders: await this.kitchenView(page),
      ...(rows.length > HISTORY_ROWS ? { next: page.at(-1)!.id } : {}),
    };
  }

  /** Pedidos tal como los ve el restaurante: lo que lleva cada uno y nada de quien lo pidió. */
  private async kitchenView(rows: (typeof orders.$inferSelect)[]): Promise<KitchenOrder[]> {
    const now = this.ctx.clock.now();
    const lines = rows.length
      ? await this.ctx.db
          .select()
          .from(orderItems)
          .where(
            inArray(
              orderItems.orderId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(orderItems.position))
      : [];
    const reported = rows.length
      ? await this.ctx.db
          .select()
          .from(issues)
          .where(
            inArray(
              issues.orderId,
              rows.map((row) => row.id),
            ),
          )
      : [];
    const issueOf = new Map(reported.map((issue) => [issue.orderId, issue]));
    /** Lo ya decidido: qué se reclamó y, si no hubo acuerdo, qué decidió LUMEN (R7A-03). */
    const complaint = (id: string) => {
      const issue = issueOf.get(id);
      if (issue?.status !== 'devuelta' && issue?.status !== 'denegada') return {};
      const byLumen = issue.status === 'denegada' || issue.rejectedAt;
      return {
        complaint: { reason: issue.reason, text: issue.text },
        ...(byLumen ? { verdict: issue.status } : {}),
      };
    };
    const returned = (row: (typeof rows)[number]) => row.subtotalCents - earnedCents(row);
    return rows.map((row) => ({
      id: row.id,
      status: statusOf(row, now),
      mode: row.mode,
      items: lines
        .filter((line) => line.orderId === row.id)
        .map(({ name, quantity, note }) => ({ name, quantity, note })),
      subtotalCents: row.subtotalCents,
      canReject: rejectable(row, now),
      groupId: row.groupId && groupTag(row.groupId),
      createdAt: row.createdAt.toISOString(),
      readyAt: timeline(row).readyAt.toISOString(),
      ...(returned(row) ? { returnedCents: returned(row) } : {}),
      ...(issueOf.get(row.id)?.status === 'soporte' ? { underReview: true as const } : {}),
      ...complaint(row.id),
    }));
  }

  /** Las mesas del restaurante sin cancelar que están ocupadas ahora o están por venir. */
  private pendingTables(restaurantId: string, now: LocalNow) {
    return and(
      eq(reservations.restaurantId, restaurantId),
      isNull(reservations.cancelledAt),
      upcomingFrom({ ...now, minutes: now.minutes - RESERVATION_TABLE_MINUTES }),
    );
  }

  /** Cuántas mesas y personas vienen cada día: el último no puede salir a medias (R6A-02). */
  private async bookingDays(restaurantId: string, now: LocalNow): Promise<BookingDay[]> {
    return this.ctx.db
      .select({
        date: reservations.day,
        tables: count(),
        // Quien ya ha llegado no se espera.
        people: sql<number>`coalesce(sum(${reservations.partySize}) filter (where ${upcomingFrom(now)}), 0)::int`,
      })
      .from(reservations)
      .where(this.pendingTables(restaurantId, now))
      .groupBy(reservations.day)
      .orderBy(asc(reservations.day));
  }

  /** Las mesas de esos días, por orden de llegada. */
  private async bookings(
    restaurantId: string,
    now: LocalNow,
    days: string[],
  ): Promise<TableBooking[]> {
    const rows = await this.ctx.db
      .select()
      .from(reservations)
      .where(and(this.pendingTables(restaurantId, now), inArray(reservations.day, days)))
      .orderBy(asc(reservations.day), asc(reservations.minutes));
    return rows.map((row) => ({
      id: row.id,
      date: row.day,
      time: clockText(row.minutes),
      partySize: row.partySize,
      occasion: row.occasion,
      notes: row.notes,
      ...(row.discountPercent ? { discountPercent: row.discountPercent } : {}),
      ...(isUpcoming(row, now) ? {} : { started: true as const }),
    }));
  }

  /** Las mesas de un día del restaurante propio. */
  async dayBookings(ownerId: string, restaurantId: string, date: string): Promise<DayBookings> {
    await this.owned(ownerId, restaurantId);
    const now = localNow(this.ctx.clock.now());
    return { reservations: await this.bookings(restaurantId, now, [date]) };
  }

  /** Los próximos días con mesas y las de los primeros, sin cortar ninguno. */
  private async agenda(restaurantId: string, now: LocalNow) {
    const bookingDays = await this.bookingDays(restaurantId, now);
    let tables = 0;
    const shown = bookingDays.filter((day, i) => (tables += day.tables) <= PANEL_TABLES || !i);
    const days = shown.map(({ date }) => date);
    return { bookingDays, reservations: await this.bookings(restaurantId, now, days) };
  }

  async panel(ownerId: string, restaurantId: string): Promise<RestaurantPanel> {
    const row = await this.owned(ownerId, restaurantId);
    const now = this.ctx.clock.now();
    const [[restaurant], kitchen, today, claims, agenda, menu] = await Promise.all([
      this.cards([row]),
      this.kitchen(restaurantId, now),
      this.today(restaurantId, now),
      this.orderService.claims('revision', { restaurantId }),
      this.agenda(restaurantId, localNow(now)),
      this.menu(restaurantId),
    ]);
    const gaps: Record<PanelGap, boolean> = {
      descripcion: !row.description.trim(),
      carta: !menu.length,
      aforo: !row.seats,
    };
    return {
      restaurant: restaurant!,
      details: { description: row.description, seats: row.seats },
      missing: PANEL_GAPS.filter((gap) => gaps[gap]),
      ...today,
      ...(claims.length
        ? {
            claims: claims.map(
              // Lo demás es para soporte: de quién es y cuántas lleva.
              ({
                customerId: _customer,
                restaurantId: _restaurant,
                restaurantName: _name,
                venueOwnerId: _owner,
                venueAnswer: _answer,
                rejectedAt: _rejected,
                answer: _denied,
                ...claim
              }) => claim,
            ),
          }
        : {}),
      orders: kitchen,
      ...agenda,
      dishes: menu,
    };
  }

  /** El restaurante de un pedido, si es de quien pregunta; si no, como si no existiera. */
  private async ownedOrder(ownerId: string, orderId: string): Promise<string> {
    const [order] = await this.ctx.db
      .select({ restaurantId: orders.restaurantId })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, order.restaurantId);
    return order.restaurantId;
  }

  /** Rechaza un pedido del restaurante propio que aún no ha salido; el cliente recupera todo. */
  async rejectOrder(ownerId: string, orderId: string): Promise<void> {
    await this.orderService.reject(await this.ownedOrder(ownerId, orderId), orderId);
  }

  /** El restaurante contesta a una incidencia: devuelve lo reclamado o la deja en manos de soporte. */
  async answerClaim(
    ownerId: string,
    orderId: string,
    { refund, answer }: ClaimAnswer,
  ): Promise<void> {
    const restaurantId = await this.ownedOrder(ownerId, orderId);
    await this.orderService.answerClaim('revision', orderId, refund, { restaurantId, answer });
  }

  /** Respuesta pública a una reseña del restaurante propio; vacía la quita. */
  async reply(ownerId: string, reviewId: string, text: string, seen?: Date): Promise<void> {
    const [review] = await this.ctx.db.select().from(reviews).where(eq(reviews.id, reviewId));
    if (!review || review.deletedAt) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, review.restaurantId);
    // Moderación le retiró la que puso: no la cambia por otra.
    if (review.replyRemovedAt) throw new LumenError('FORBIDDEN');
    // Con la reseña que leyó: si ha cambiado, contestaría a otra cosa (R5B-04).
    const answered = await this.ctx.db
      .update(reviews)
      .set({ reply: text || null })
      .where(and(eq(reviews.id, reviewId), eq(reviews.updatedAt, seen ?? review.updatedAt)))
      .returning({ id: reviews.id });
    if (!answered.length) throw new LumenError('CONFLICT');
  }

  /**
   * Baja de la cuenta (NUC-14): sus locales cierran y pierden a su dueño. Lo que aún no hubiera
   * salido de cocina se rechaza y se devuelve.
   */
  async purge(ownerId: string): Promise<void> {
    const venues = await this.ctx.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    if (!venues.length) return;
    const ids = venues.map((venue) => venue.id);
    await this.retire(ids);
    await this.orderService.rejectUnsettled(ids);
    await this.orderService.forgetAnswers(ids);
    await this.ctx.db
      .update(reviews)
      .set({ reply: null })
      .where(inArray(reviews.restaurantId, ids));
    await this.ctx.db
      .update(dishes)
      .set({ description: '' })
      .where(inArray(dishes.restaurantId, ids));
    await this.ctx.db
      .update(restaurants)
      // El nombre queda en los pedidos de los demás; lo demás del local ya no le hace falta a nadie.
      .set({ ownerId: null, address: '', description: '' })
      .where(inArray(restaurants.id, ids));
  }
}

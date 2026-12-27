import {
  LumenError,
  MENU_DISHES_MAX,
  OWNED_RESTAURANTS_MAX,
  PANEL_GAPS,
  type DishInput,
  type KitchenOrder,
  type OpeningHours,
  type OwnedDish,
  type OwnedRestaurant,
  type OwnedRestaurantInput,
  type PanelGap,
  type RestaurantPanel,
  type TableBooking,
  type VenueDetails,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gte, inArray, isNull, max, sum } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { clockMinutes, clockText, localNow } from './localtime';
import { isOpen, type RestaurantRow } from './restaurants';
import type { OrderService } from './orders';
import type { ReviewService } from './reviews';
import { dishes, orderItems, orders, reservations, restaurants, reviews } from './schema';
import { rejectable, statusOf } from './timeline';

/** Pedidos y reservas que caben en el panel. */
const PANEL_ROWS = 30;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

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
  ) {}

  /** `true` si la cuenta gestiona ese restaurante; lo usan otros pilares a través del servidor. */
  async owns(ownerId: string, restaurantId: string): Promise<boolean> {
    return !!(await this.find(ownerId, restaurantId));
  }

  private async find(ownerId: string, restaurantId: string): Promise<RestaurantRow | undefined> {
    const [row] = await this.ctx.db
      .select()
      .from(restaurants)
      .where(
        and(eq(restaurants.id, restaurantId), eq(restaurants.ownerId, ownerId), restaurants.active),
      );
    return row;
  }

  /** Lo ajeno responde igual que lo que no existe. */
  async owned(ownerId: string, restaurantId: string): Promise<RestaurantRow> {
    const row = await this.find(ownerId, restaurantId);
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async cards(rows: RestaurantRow[]): Promise<OwnedRestaurant[]> {
    const ratings = await this.reviewService.summaries(rows.map((row) => row.id));
    const now = this.ctx.clock.now();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      open: isOpen(row, now),
      rating: ratings.get(row.id) ?? null,
      bookingDiscountPercent: row.bookingDiscount,
      opensAt: clockText(row.opensAt),
      closesAt: clockText(row.closesAt),
    }));
  }

  async list(ownerId: string): Promise<OwnedRestaurant[]> {
    const rows = await this.ctx.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), restaurants.active))
      .orderBy(asc(restaurants.id));
    return this.cards(rows);
  }

  async create(ownerId: string, input: OwnedRestaurantInput): Promise<OwnedRestaurant> {
    const mine = await this.list(ownerId);
    if (mine.length >= OWNED_RESTAURANTS_MAX) throw new LumenError('CONFLICT');
    const [{ last } = { last: 0 }] = await this.ctx.db
      .select({ last: max(restaurants.position) })
      .from(restaurants);
    const row = {
      ...input,
      id: uuidv7(),
      ownerId,
      opensAt: clockMinutes(input.opensAt),
      closesAt: clockMinutes(input.closesAt),
      position: (last ?? 0) + 1,
    };
    await this.ctx.db.insert(restaurants).values(row);
    return (await this.cards([await this.owned(ownerId, row.id)]))[0]!;
  }

  async addDish(ownerId: string, restaurantId: string, input: DishInput): Promise<OwnedDish> {
    await this.owned(ownerId, restaurantId);
    const [{ total, last } = { total: 0, last: 0 }] = await this.ctx.db
      .select({ total: count(), last: max(dishes.position) })
      .from(dishes)
      .where(eq(dishes.restaurantId, restaurantId));
    if (total >= MENU_DISHES_MAX) throw new LumenError('CONFLICT');
    const dish = { ...input, id: uuidv7(), restaurantId, position: (last ?? 0) + 1 };
    await this.ctx.db.insert(dishes).values(dish);
    const { restaurantId: _restaurant, position: _position, ...view } = dish;
    return { ...view, available: true };
  }

  /** El plato, solo si es de un restaurante de quien pregunta. */
  /** El descuento por reservar vale para las reservas que se hagan desde ahora (COM-19). */
  async setBookingDiscount(ownerId: string, restaurantId: string, percent: number): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db
      .update(restaurants)
      .set({ bookingDiscount: percent })
      .where(eq(restaurants.id, restaurantId));
  }

  /** El horario nuevo vale desde ya: decide si está abierto y qué horas se pueden reservar. */
  async setHours(ownerId: string, restaurantId: string, hours: OpeningHours): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db
      .update(restaurants)
      .set({ opensAt: clockMinutes(hours.opensAt), closesAt: clockMinutes(hours.closesAt) })
      .where(eq(restaurants.id, restaurantId));
  }

  /** Descripción y plazas de comedor de la ficha (AUD-05). */
  async setDetails(ownerId: string, restaurantId: string, details: VenueDetails): Promise<void> {
    await this.owned(ownerId, restaurantId);
    await this.ctx.db.update(restaurants).set(details).where(eq(restaurants.id, restaurantId));
  }

  private async ownDish(ownerId: string, dishId: string): Promise<void> {
    const [dish] = await this.ctx.db
      .select({ restaurantId: dishes.restaurantId })
      .from(dishes)
      .where(eq(dishes.id, dishId));
    if (!dish) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, dish.restaurantId);
  }

  /** Quitar un plato de la venta no lo borra: los pedidos ya hechos lo siguen nombrando. */
  async setDishAvailable(ownerId: string, dishId: string, available: boolean): Promise<void> {
    await this.ownDish(ownerId, dishId);
    await this.ctx.db.update(dishes).set({ available }).where(eq(dishes.id, dishId));
  }

  /**
   * Corregir un plato: nombre, precio, sección y alérgenos. Los pedidos ya hechos guardan el
   * nombre y el precio que tenía al pedirse, así que no cambian.
   */
  async updateDish(ownerId: string, dishId: string, input: DishInput): Promise<void> {
    await this.ownDish(ownerId, dishId);
    await this.ctx.db.update(dishes).set(input).where(eq(dishes.id, dishId));
  }

  private async menu(restaurantId: string): Promise<OwnedDish[]> {
    const rows = await this.ctx.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, restaurantId))
      .orderBy(asc(dishes.position));
    return rows.map(({ restaurantId: _restaurant, position: _position, ...dish }) => dish);
  }

  /**
   * Pedidos y ventas desde la medianoche del restaurante. Se cuentan aparte de la lista del panel,
   * que solo trae los últimos: en un día con muchos pedidos las cifras no se quedan cortas (EST-51).
   */
  private async today(restaurantId: string, now: Date) {
    const midnight = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
    midnight.setTime(midnight.getTime() - localNow(now).minutes * MINUTE_MS);
    const [row] = await this.ctx.db
      .select({ orders: count(), cents: sum(orders.subtotalCents) })
      .from(orders)
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          isNull(orders.cancelledAt),
          gte(orders.createdAt, midnight),
        ),
      );
    return { ordersToday: row?.orders ?? 0, salesTodayCents: Number(row?.cents ?? 0) };
  }

  /** Pedidos del último día sin cancelar, del más reciente al más antiguo. */
  private async kitchen(restaurantId: string, now: Date): Promise<KitchenOrder[]> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          isNull(orders.cancelledAt),
          gte(orders.createdAt, new Date(now.getTime() - DAY_MS)),
        ),
      )
      .orderBy(desc(orders.id))
      .limit(PANEL_ROWS);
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
    return rows.map((row) => ({
      id: row.id,
      status: statusOf(row, now),
      mode: row.mode,
      items: lines
        .filter((line) => line.orderId === row.id)
        .map(({ name, quantity, note }) => ({ name, quantity, note })),
      subtotalCents: row.subtotalCents,
      canReject: rejectable(row, now),
      groupId: row.groupId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** Reservas de hoy en adelante sin cancelar, por orden de llegada a la mesa. */
  private async bookings(restaurantId: string, today: string): Promise<TableBooking[]> {
    const rows = await this.ctx.db
      .select()
      .from(reservations)
      .where(
        and(
          eq(reservations.restaurantId, restaurantId),
          isNull(reservations.cancelledAt),
          gte(reservations.day, today),
        ),
      )
      .orderBy(asc(reservations.day), asc(reservations.minutes))
      .limit(PANEL_ROWS);
    return rows.map((row) => ({
      id: row.id,
      date: row.day,
      time: clockText(row.minutes),
      partySize: row.partySize,
      occasion: row.occasion,
      notes: row.notes,
    }));
  }

  async panel(ownerId: string, restaurantId: string): Promise<RestaurantPanel> {
    const row = await this.owned(ownerId, restaurantId);
    const now = this.ctx.clock.now();
    const [[restaurant], kitchen, today, claims, tables, menu] = await Promise.all([
      this.cards([row]),
      this.kitchen(restaurantId, now),
      this.today(restaurantId, now),
      this.orderService.claims('revision', restaurantId),
      this.bookings(restaurantId, localNow(now).day),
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
              // Lo demás es para soporte: quién lo pidió, la forma de entrega y las fechas.
              ({ orderId, items, totalCents, text, createdAt }) => ({
                orderId,
                items,
                totalCents,
                text,
                createdAt,
              }),
            ),
          }
        : {}),
      orders: kitchen,
      reservations: tables,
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

  /** El restaurante contesta a un «no llegó»: devuelve el pedido o lo deja en manos de soporte. */
  async answerClaim(ownerId: string, orderId: string, refund: boolean): Promise<void> {
    const restaurantId = await this.ownedOrder(ownerId, orderId);
    await this.orderService.answerClaim('revision', orderId, refund, { restaurantId });
  }

  /** Respuesta pública a una reseña del restaurante propio; vacía la quita. */
  async reply(ownerId: string, reviewId: string, text: string): Promise<void> {
    const [review] = await this.ctx.db.select().from(reviews).where(eq(reviews.id, reviewId));
    if (!review || review.deletedAt) throw new LumenError('NOT_FOUND');
    await this.owned(ownerId, review.restaurantId);
    await this.ctx.db
      .update(reviews)
      .set({ reply: text || null })
      .where(eq(reviews.id, reviewId));
  }

  /** Baja de la cuenta (NUC-14): sus restaurantes dejan de salir y pierden a su dueño. */
  async purge(ownerId: string): Promise<void> {
    const own = this.ctx.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    await this.ctx.db
      .update(dishes)
      .set({ description: '' })
      .where(inArray(dishes.restaurantId, own));
    const closed = await this.ctx.db
      .update(restaurants)
      // El nombre queda en los pedidos de los demás; lo demás del local ya no le hace falta a nadie.
      .set({ active: false, ownerId: null, address: '', description: '' })
      .where(eq(restaurants.ownerId, ownerId))
      .returning({ id: restaurants.id });
    const ids = closed.map(({ id }) => id);
    const now = this.ctx.clock.now();
    // Las mesas por venir tampoco se quedan confirmadas en un sitio que ya no abre.
    await this.ctx.db
      .update(reservations)
      .set({ cancelledAt: now, venueClosed: true })
      .where(
        and(
          inArray(reservations.restaurantId, ids),
          isNull(reservations.cancelledAt),
          gte(reservations.day, localNow(now).day),
        ),
      );
    await this.orderService.rejectUnsettled(ids);
  }
}

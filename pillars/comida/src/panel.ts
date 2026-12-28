import { createHash } from 'node:crypto';
import {
  PANEL_GAPS,
  RESERVATION_TABLE_MINUTES,
  type BookingDay,
  type DayBookings,
  type KitchenOrder,
  type PanelGap,
  type RestaurantPanel,
  type TableBooking,
  type VenueOrders,
} from '@lumen/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
  sum,
} from 'drizzle-orm';
import type { ComidaContext } from './context';
import type { ClaimService } from './claims';
import type { OwnerService } from './owners';
import { clockText, DAY_MS, localNow, startOfDay, type LocalNow } from './localtime';
import { isUpcoming, upcomingFrom, type ReservationService } from './reservations';
import { issues, orderItems, orders, reservations } from './schema';
import { EARNED, earnedCents } from './settlements';
import { rejectable, statusOf, timeline } from './timeline';

/** Mesas que trae el panel, por días enteros: las de los demás días se piden al abrirlos. */
const PANEL_TABLES = 200;
/** Pedidos de cada página del historial. */
const HISTORY_ROWS = 30;
/** Pedidos sin cancelar de un día en los que se buscan los que hay que preparar. */
const KITCHEN_ROWS = 2000;
/** De los pedidos que ya no hay que preparar, los últimos. */
const FINISHED_SHOWN = 10;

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

/** El día a día de un restaurante para quien lo lleva (COM-28): cocina, mesas, ventas y lo que falta. */
export class PanelService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly owners: OwnerService,
    private readonly claims: ClaimService,
    private readonly reservationService: ReservationService,
  ) {}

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
    await this.owners.owned(ownerId, restaurantId);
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
      const byLumen = issue.status === 'denegada' || issue.escalatedAt;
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
    const those = and(this.pendingTables(restaurantId, now), inArray(reservations.day, days));
    return this.tables(those, now);
  }

  private async tables(which: SQL | undefined, now: LocalNow): Promise<TableBooking[]> {
    const rows = await this.ctx.db
      .select()
      .from(reservations)
      .where(which)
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
      ...(row.noShow ? { noShow: true as const } : {}),
    }));
  }

  /** Las mesas de un día del restaurante propio. */
  async dayBookings(ownerId: string, restaurantId: string, date: string): Promise<DayBookings> {
    await this.owners.owned(ownerId, restaurantId);
    const now = localNow(this.ctx.clock.now());
    return { reservations: await this.bookings(restaurantId, now, [date]) };
  }

  /** Los próximos días con mesas y las de los primeros, sin cortar ninguno. */
  private async agenda(restaurantId: string, now: LocalNow) {
    const bookingDays = await this.bookingDays(restaurantId, now);
    let tables = 0;
    const shown = bookingDays.filter((day, i) => (tables += day.tables) <= PANEL_TABLES || !i);
    const days = shown.map(({ date }) => date);
    const [upcoming, pastTables] = await Promise.all([
      this.bookings(restaurantId, now, days),
      this.tables(this.reservationService.recentlyStarted(restaurantId), now),
    ]);
    return { bookingDays, reservations: upcoming, ...(pastTables.length ? { pastTables } : {}) };
  }

  async of(ownerId: string, restaurantId: string): Promise<RestaurantPanel> {
    const row = await this.owners.owned(ownerId, restaurantId);
    const now = this.ctx.clock.now();
    const [[restaurant], kitchen, today, claims, agenda, menu] = await Promise.all([
      this.owners.cards([row]),
      this.kitchen(restaurantId, now),
      this.today(restaurantId, now),
      this.claims.list('revision', { restaurantId }),
      this.agenda(restaurantId, localNow(now)),
      this.owners.menu(restaurantId),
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
}

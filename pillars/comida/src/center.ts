import { noticeOf, noticePerRef, type CenterSource, type Notice } from '@lumen/contracts';
import { and, desc, eq, gt, gte, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { DAY_MS, localNow } from './localtime';
import { orders, issues, reservations, restaurants } from './schema';
import { rejectable } from './timeline';
import type { OrderService } from './orders';
import type { WaitlistService } from './waitlist';

/** Lo que se recuerda un cambio que ya no tiene nada que hacer. */
const RECENT_MS = 7 * DAY_MS;
/** Un pedido más viejo ya no está en cocina, tarde lo que tarde el restaurante. */
const KITCHEN_MS = DAY_MS;
const ROWS_MAX = 200;

/**
 * Lo que Comida aporta al centro del Núcleo (TRV-04). A quien pide: las horas que esperaba y ya
 * tienen sitio (COM-31), el pedido o la mesa que ha cancelado el restaurante y, un mes, el «no llegó»
 * que soporte no ha devuelto: el devuelto ya lo dice Banco (JOR-04). A quien lleva un restaurante:
 * los pedidos en cocina, las reservas nuevas, los «no llegó» por contestar y lo que LUMEN decidió. Los nombres del local y
 * de quien pide no salen de Comida.
 */
export function comidaCenterSource(
  ctx: ComidaContext,
  waitlist: WaitlistService,
  orderService: OrderService,
): CenterSource {
  async function forCustomer(accountId: string, week: Date): Promise<Notice[]> {
    const [openings, denied, rejected, closed] = await Promise.all([
      waitlist.openings(accountId),
      orderService.denied(accountId),
      ctx.db
        .select({ id: orders.id, at: orders.cancelledAt })
        .from(orders)
        .where(and(eq(orders.ownerId, accountId), orders.rejected, gt(orders.cancelledAt, week))),
      ctx.db
        .select({ id: reservations.id, at: reservations.cancelledAt })
        .from(reservations)
        .where(
          and(
            eq(reservations.ownerId, accountId),
            reservations.byVenue,
            gt(reservations.cancelledAt, week),
          ),
        ),
    ]);
    return [
      ...openings.map(({ entry, since }) =>
        noticeOf('comida.table', entry.id, {
          ref: entry.restaurantId,
          detail: `${entry.date}T${entry.time}`,
          at: since,
        }),
      ),
      ...denied.map(({ orderId, at }) =>
        noticeOf('comida.denied', orderId, { ref: orderId, at: at! }),
      ),
      ...rejected.map(({ id, at }) => noticeOf('comida.rejected', id, { ref: id, at: at! })),
      ...closed.map(({ id, at }) => noticeOf('comida.tableCancelled', id, { ref: id, at: at! })),
    ];
  }

  async function forOwner(accountId: string, now: Date, week: Date): Promise<Notice[]> {
    const mine = eq(restaurants.ownerId, accountId);
    const ordersWhere = (where: SQL | undefined) =>
      ctx.db
        .select({
          order: orders,
          claimedAt: issues.createdAt,
          decidedAt: sql<Date>`coalesce(${issues.answeredAt}, ${issues.deniedAt})`.mapWith(
            issues.answeredAt,
          ),
        })
        .from(orders)
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .leftJoin(issues, eq(issues.orderId, orders.id))
        .where(and(mine, where))
        .orderBy(desc(orders.id))
        .limit(ROWS_MAX);
    const [recent, claims, decided, booked] = await Promise.all([
      ordersWhere(
        and(isNull(orders.cancelledAt), gt(orders.createdAt, new Date(now.getTime() - KITCHEN_MS))),
      ),
      ordersWhere(eq(issues.status, 'revision')),
      // Lo que el restaurante no aceptó y ya ha decidido LUMEN (R7A-03).
      ordersWhere(
        and(
          isNotNull(issues.rejectedAt),
          or(gt(issues.answeredAt, week), gt(issues.deniedAt, week)),
        ),
      ),
      ctx.db
        .select({
          id: reservations.id,
          ref: reservations.restaurantId,
          at: reservations.createdAt,
        })
        .from(reservations)
        .innerJoin(restaurants, eq(restaurants.id, reservations.restaurantId))
        .where(
          and(
            mine,
            isNull(reservations.cancelledAt),
            gte(reservations.day, localNow(now).day),
            gt(reservations.createdAt, week),
          ),
        )
        .orderBy(desc(reservations.id))
        .limit(ROWS_MAX),
    ]);
    const cooking = recent
      .filter(({ order }) => rejectable(order, now))
      .map(({ order }) => ({ id: order.id, ref: order.restaurantId, at: order.createdAt }));
    return [
      ...noticePerRef('comida.order', cooking),
      ...noticePerRef('comida.booking', booked),
      ...claims.map(({ order, claimedAt }) =>
        noticeOf('comida.claim', order.id, { ref: order.restaurantId, at: claimedAt! }),
      ),
      ...decided.map(({ order, decidedAt }) =>
        noticeOf('comida.verdict', order.id, { ref: order.restaurantId, at: decidedAt }),
      ),
    ];
  }

  return {
    topic: 'comida',

    async notices({ accountId }): Promise<Notice[]> {
      const now = ctx.clock.now();
      const week = new Date(now.getTime() - RECENT_MS);
      const both = await Promise.all([
        forCustomer(accountId, week),
        forOwner(accountId, now, week),
      ]);
      return both.flat();
    },
  };
}

import { noticeOf, noticePerRef, type CenterSource, type Notice } from '@lumen/contracts';
import {
  and,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import type { ComidaContext } from './context';
import { DAY_MS, localNow } from './localtime';
import { issues, maybeCooking, orders, reservations, restaurants } from './schema';
import { rejectable } from './timeline';
import type { ClaimService } from './claims';
import type { WaitlistService } from './waitlist';

/** Lo que se recuerda un cambio que ya no tiene nada que hacer. */
const RECENT_MS = 7 * DAY_MS;
const ROWS_MAX = 200;

/**
 * Lo que Comida aporta al centro del Núcleo (TRV-04). A quien pide: las horas que esperaba y ya
 * tienen sitio (COM-31), el pedido o la mesa que ha cancelado el restaurante y, un mes, lo reclamado
 * que soporte no ha devuelto: lo devuelto ya lo dice Banco (JOR-04). A quien lleva un restaurante:
 * los pedidos en cocina, las reservas nuevas, las incidencias por contestar y lo que LUMEN decidió. Los nombres del local y
 * de quien pide no salen de Comida.
 */
export function comidaCenterSource(
  ctx: ComidaContext,
  waitlist: WaitlistService,
  claims: ClaimService,
): CenterSource {
  async function forCustomer(accountId: string, week: Date): Promise<Notice[]> {
    const [openings, denied, rejected, closed] = await Promise.all([
      waitlist.openings(accountId),
      claims.denied(accountId),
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
    const tables = (
      where: SQLWrapper,
      when: typeof reservations.createdAt | typeof reservations.cancelledAt,
    ) =>
      ctx.db
        .select({
          id: reservations.id,
          ref: reservations.restaurantId,
          at: sql<Date>`${when}`.mapWith(reservations.createdAt),
        })
        .from(reservations)
        .innerJoin(restaurants, eq(restaurants.id, reservations.restaurantId))
        .where(and(mine, gte(reservations.day, localNow(now).day), gt(when, week), sql`${where}`))
        .orderBy(desc(reservations.id))
        .limit(ROWS_MAX);
    const [recent, toAnswer, decided, booked, gone] = await Promise.all([
      ordersWhere(maybeCooking(now)),
      ordersWhere(eq(issues.status, 'revision')),
      // Lo que pasó a soporte, porque el restaurante no lo aceptó o no contestó, y ya está decidido.
      ordersWhere(
        and(
          isNotNull(issues.escalatedAt),
          or(gt(issues.answeredAt, week), gt(issues.deniedAt, week)),
        ),
      ),
      tables(isNull(reservations.cancelledAt), reservations.createdAt),
      tables(reservations.byLumen, reservations.cancelledAt),
    ]);
    const cooking = recent
      .filter(({ order }) => rejectable(order, now))
      .map(({ order }) => ({ id: order.id, ref: order.restaurantId, at: order.createdAt }));
    return [
      ...noticePerRef('comida.order', cooking),
      ...noticePerRef('comida.booking', booked),
      ...noticePerRef('comida.bookingGone', gone),
      ...toAnswer.map(({ order, claimedAt }) =>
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

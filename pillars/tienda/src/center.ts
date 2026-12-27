import { RECALL_DAYS, RETURN_REMIND_DAYS, type CenterSource, type Notice } from '@lumen/contracts';
import { and, desc, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orderItems, orders, products, shops } from './schema';
import {
  DAY_MS,
  deadlineOf,
  deliveryOf,
  returnLapsedAt,
  statusOf,
  waitsForShop,
  type OrderRow,
} from './status';

/** Cuánto se sigue avisando de un pedido ya cerrado. */
const CLOSED_DAYS = 14;
const SHOWN = 100;

type Told = [kind: Notice['kind'], at: Date];

/** De una devolución: que ya se sabe a dónde mandarla, que se acaba el plazo o que se cerró. */
function returnNotice(row: OrderRow, now: Date): Told | null {
  if (row.returnSentAt || !row.returnAddress) return null;
  const lapsed = returnLapsedAt(row, now);
  if (lapsed) return ['tienda.returnLapsed', lapsed];
  const remind = new Date(deadlineOf(row, now)!.getTime() - RETURN_REMIND_DAYS * DAY_MS);
  if (now >= remind) return ['tienda.returnEnding', remind];
  return row.returnAddressAt && ['tienda.returnReady', row.returnAddressAt];
}

/** A quien compra: cómo va el pedido y lo que le toca hacer. */
function forBuyer(row: OrderRow, now: Date): Told | null {
  if (row.cancelledAt)
    return row.cancelledBy === 'comprador' ? null : ['tienda.cancelled', row.cancelledAt];
  if (row.returnedAt)
    return [row.returnedBy === 'lumen' ? 'tienda.verdict' : 'tienda.refunded', row.returnedAt];
  const status = statusOf(row, now);
  if (status === 'enviado') return ['tienda.shipped', row.shippedAt!];
  if (status !== 'entregado') {
    if (!row.disputedAt) return status === 'devolucion' ? returnNotice(row, now) : null;
    // Sin texto no es que la tienda discrepe: no contestó y lo mira el equipo.
    return [row.disputeText ? 'tienda.disputed' : 'tienda.review', row.disputedAt];
  }
  if (row.decidedAt) return ['tienda.verdict', row.decidedAt];
  if (row.returnAskedAt) return returnNotice(row, now);
  // Lo hemos dado por entregado: si no lo tiene, está a tiempo de decirlo.
  return row.deliveredAt ? null : ['tienda.delivered', deliveryOf(row, now)!];
}

/** A quien vende: lo que espera algo suyo, lo que ha cobrado y lo que se cerró sin que lo hiciera él. */
function forSeller(row: OrderRow, now: Date): Told | null {
  if (row.payoutId && row.settledAt) return ['tienda.paid', row.settledAt];
  if (row.cancelledAt)
    return row.cancelledBy === 'tienda' ? null : ['tienda.cancelled', row.cancelledAt];
  if (row.returnedAt) {
    if (row.returnedBy === 'lumen') return ['tienda.verdict', row.returnedAt];
    return row.returnedBy === 'plazo' ? ['tienda.refunded', row.returnedAt] : null;
  }
  if (row.decidedAt && statusOf(row, now) === 'entregado') return ['tienda.verdict', row.decidedAt];
  if (row.disputedAt && !row.disputeText) return ['tienda.review', row.disputedAt];
  if (!waitsForShop(row, now)) return null;
  if (row.claimedAt) return ['tienda.claim', row.claimedAt];
  const returning = row.returnSentAt ?? row.returnAskedAt;
  return returning ? ['tienda.return', returning] : ['tienda.order', row.createdAt];
}

/** Lo último que pasó con el pedido: con muchas ventas, lo antiguo que se mueve no se queda fuera. */
const MOVED = sql`greatest(${orders.createdAt}, ${orders.shippedAt}, ${orders.claimedAt}, ${orders.returnAskedAt}, ${orders.returnAddressAt}, ${orders.returnSentAt}, ${orders.disputedAt}, ${orders.decidedAt}, ${orders.settledAt})`;
/** Una venta que va de camino sin que nadie diga nada no da ningún aviso a la tienda. */
const TELLS_SELLER = or(
  isNull(orders.shippedAt),
  isNotNull(orders.claimedAt),
  isNotNull(orders.returnAskedAt),
  isNotNull(orders.decidedAt),
  isNotNull(orders.settledAt),
);

/**
 * Lo que la Tienda aporta al centro del Núcleo (TRV-04): en qué han cambiado los pedidos de una
 * persona, los que hizo y los que le han hecho. Sin nombres ni productos.
 */
export function tiendaCenterSource(ctx: TiendaContext): CenterSource {
  return {
    topic: 'tienda',

    async notices({ accountId }): Promise<Notice[]> {
      const now = ctx.clock.now();
      const recent = new Date(now.getTime() - CLOSED_DAYS * DAY_MS);
      const rows = await ctx.db
        .select()
        .from(orders)
        .where(
          and(
            or(eq(orders.buyerId, accountId), and(eq(orders.sellerId, accountId), TELLS_SELLER)),
            or(isNull(orders.settledAt), gt(orders.settledAt, recent)),
          ),
        )
        .orderBy(desc(MOVED))
        .limit(SHOWN);
      const told = rows.flatMap((row): Notice[] => {
        const buys = row.buyerId === accountId;
        const news = buys ? forBuyer(row, now) : forSeller(row, now);
        // Qué lado es: el mismo aviso de cancelación llega a las dos partes.
        return news ? [notice(row.id, buys ? 'compra' : 'venta', news)] : [];
      });
      return [...told, ...(await recalled(ctx, accountId, recent))];
    },
  };
}

const notice = (orderId: string, detail: 'compra' | 'venta', [kind, at]: Told): Notice => ({
  id: `${kind}:${orderId}`,
  topic: 'tienda',
  kind,
  actors: [],
  others: 0,
  ref: orderId,
  detail,
  at: at.toISOString(),
});

/** Moderación ha retirado algo que esta persona compró y recibió hace poco (DSA art. 32). */
async function recalled(ctx: TiendaContext, buyerId: string, recent: Date): Promise<Notice[]> {
  const removedAt = sql<Date>`coalesce(${products.removedAt}, ${shops.removedAt})`.mapWith(
    products.removedAt,
  );
  const rows = await ctx.db
    .selectDistinctOn([orders.id], { id: orders.id, at: removedAt })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(products, eq(products.id, orderItems.productId))
    .innerJoin(shops, eq(shops.id, products.shopId))
    .where(
      and(
        eq(orders.buyerId, buyerId),
        isNotNull(orders.shippedAt),
        isNull(orders.returnedAt),
        gt(removedAt, recent),
        sql`${orders.createdAt} > ${removedAt} - make_interval(days => ${RECALL_DAYS})`,
      ),
    )
    .orderBy(orders.id);
  return rows.map(({ id, at }) => notice(id, 'compra', ['tienda.recalled', at]));
}

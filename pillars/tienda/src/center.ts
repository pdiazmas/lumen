import {
  dayEnd,
  dayStart,
  noticeOf,
  noticePerRef,
  RECALL_DAYS,
  RETURN_REMIND_DAYS,
  workDay,
  type CenterSource,
  type Notice,
} from '@lumen/contracts';
import { and, desc, eq, gt, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orderItems, orders, products, shops } from './schema';
import {
  DAY_MS,
  deadlineOf,
  deliveryOf,
  isDecided,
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

/** No es que la tienda discrepe: no contestó a tiempo, o el equipo lo ha vuelto a abrir. */
const openedByTeam = (row: OrderRow) => !row.disputeText || !!row.reviewedAt;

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
    return [openedByTeam(row) ? 'tienda.review' : 'tienda.disputed', row.disputedAt];
  }
  // Lo último manda: tras una decisión se puede haber pedido devolverlo.
  if (row.returnAskedAt && !row.upheldAt) return returnNotice(row, now);
  if (isDecided(row)) return ['tienda.verdict', row.decidedAt!];
  // Lo hemos dado por entregado: si no lo tiene, está a tiempo de decirlo.
  return row.deliveredAt ? null : ['tienda.delivered', deliveryOf(row, now)!];
}

/** Hoy es el último día en que dijo que saldría, o ya ha pasado. */
const dispatchDue = ({ promisedBy }: OrderRow, now: Date) =>
  !!promisedBy && now >= dayStart(workDay(promisedBy));

/** A quien vende: lo que espera algo suyo y lo que se cerró sin que lo hiciera él. */
function forSeller(row: OrderRow, now: Date): Told | null {
  if (row.cancelledAt)
    return row.cancelledBy === 'tienda' ? null : ['tienda.cancelled', row.cancelledAt];
  if (row.returnedAt) {
    if (row.returnedBy === 'lumen') return ['tienda.verdict', row.returnedAt];
    return row.returnedBy === 'plazo' ? ['tienda.refunded', row.returnedAt] : null;
  }
  if (isDecided(row) && statusOf(row, now) === 'entregado')
    return ['tienda.verdict', row.decidedAt!];
  if (row.disputedAt && openedByTeam(row)) return ['tienda.review', row.disputedAt];
  if (statusOf(row, now) === 'devolucion' && !row.disputedAt) {
    if (row.returnSentAt) return ['tienda.returnComing', row.returnSentAt];
    // Que lo sepa desde que se pide, aunque aún no le toque hacer nada.
    return [row.returnAddress ? 'tienda.returnAsked' : 'tienda.return', row.returnAskedAt!];
  }
  if (!waitsForShop(row, now)) return null;
  if (row.claimedAt) return ['tienda.claim', row.claimedAt];
  // Llegado el día prometido se dice aparte, con todas las de ese día.
  return dispatchDue(row, now) ? null : ['tienda.order', row.createdAt];
}

/** Lo último que pasó con el pedido: con muchas ventas, lo antiguo que se mueve no se queda fuera. */
const MOVED = sql`greatest(${orders.createdAt}, ${orders.shippedAt}, ${orders.claimedAt}, ${orders.returnAskedAt}, ${orders.returnAddressAt}, ${orders.returnSentAt}, ${orders.disputedAt}, ${orders.decidedAt}, ${orders.settledAt})`;
/** Lo que se reclama o se devuelve va delante: con cien ventas nuevas no se queda fuera. */
const CLAIMED = sql`(${orders.claimedAt} is not null or ${orders.returnAskedAt} is not null)`;
/** Una venta que va de camino sin que nadie diga nada no da ningún aviso a la tienda. */
const TELLS_SELLER = or(
  isNull(orders.shippedAt),
  isNotNull(orders.claimedAt),
  isNotNull(orders.returnAskedAt),
  isNotNull(orders.decidedAt),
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
      const latest = (which: SQL | undefined) =>
        ctx.db.select().from(orders).where(which).orderBy(desc(CLAIMED), desc(MOVED)).limit(SHOWN);
      const buys = eq(orders.buyerId, accountId);
      const sells = eq(orders.sellerId, accountId);
      // Aparte lo que sigue abierto: cien cobros en un día no esconden una reclamación (R4A-07).
      const [open, closed, unsent, removed] = await Promise.all([
        latest(and(isNull(orders.settledAt), or(buys, and(sells, TELLS_SELLER)))),
        latest(and(gt(orders.settledAt, recent), or(buys, sells))),
        ctx.db
          .select()
          .from(orders)
          .where(
            and(
              sells,
              isNull(orders.shippedAt),
              isNull(orders.cancelledAt),
              lte(orders.promisedBy, dayEnd(workDay(now))),
            ),
          )
          .orderBy(desc(orders.promisedBy)),
        recalled(ctx, accountId, recent),
      ]);
      const isPaid = (row: OrderRow) => !!row.payoutId && row.sellerId === accountId;
      const told = [...open, ...closed].flatMap((row): Notice[] => {
        if (isPaid(row)) return [];
        const bought = row.buyerId === accountId;
        const news = bought ? forBuyer(row, now) : forSeller(row, now);
        // Qué lado es: el mismo aviso de cancelación llega a las dos partes.
        return news ? [notice(row.id, bought ? 'compra' : 'venta', news)] : [];
      });
      const paid = closed
        .filter(isPaid)
        .map((row) => ({ id: row.id, ref: workDay(row.settledAt!), at: row.settledAt! }))
        .sort((a, b) => b.at.getTime() - a.at.getTime());
      const late = unsent
        .filter((row) => statusOf(row, now) === 'preparando')
        .map(({ id, promisedBy }) => {
          const ref = workDay(promisedBy!);
          return { id, ref, at: dayStart(ref) };
        });
      return [
        ...told,
        ...noticePerRef('tienda.paid', paid),
        // Con una sola, el aviso la abre.
        ...noticePerRef('tienda.dispatch', late).map((one) => ({
          ...one,
          ref: one.others ? null : late.find((sale) => sale.ref === one.ref)!.id,
        })),
        ...removed,
      ];
    },
  };
}

const notice = (ref: string, detail: 'compra' | 'venta', [kind, at]: Told): Notice =>
  noticeOf(kind, ref, { ref, detail, at });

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

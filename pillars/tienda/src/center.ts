import type { CenterSource, Notice } from '@lumen/contracts';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orders } from './schema';
import { DAY_MS, deliveryOf, statusOf, waitsForShop, type OrderRow } from './status';

/** Cuánto se sigue avisando de un pedido ya cerrado. */
const CLOSED_DAYS = 14;
const SHOWN = 100;

type Told = [kind: Notice['kind'], at: Date];

/** A quien compra: que va de camino, que se da por entregado, que la tienda discrepa o cómo acabó. */
function forBuyer(row: OrderRow, now: Date): Told | null {
  if (row.cancelledAt)
    return row.cancelledBy === 'comprador' ? null : ['tienda.cancelled', row.cancelledAt];
  if (row.returnedAt) return ['tienda.refunded', row.returnedAt];
  const status = statusOf(row, now);
  if (status === 'enviado') return ['tienda.shipped', row.shippedAt!];
  if (status !== 'entregado') return row.disputedAt ? ['tienda.disputed', row.disputedAt] : null;
  if (row.decidedAt) return ['tienda.verdict', row.decidedAt];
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
  if (!waitsForShop(row, now)) return null;
  if (row.claimedAt) return ['tienda.claim', row.claimedAt];
  const returning = row.returnSentAt ?? row.returnAskedAt;
  return returning ? ['tienda.return', returning] : ['tienda.order', row.createdAt];
}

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
            or(eq(orders.buyerId, accountId), eq(orders.sellerId, accountId)),
            or(isNull(orders.settledAt), gt(orders.settledAt, recent)),
          ),
        )
        .orderBy(desc(orders.createdAt))
        .limit(SHOWN);
      return rows.flatMap((row): Notice[] => {
        const buys = row.buyerId === accountId;
        const told = buys ? forBuyer(row, now) : forSeller(row, now);
        if (!told) return [];
        const [kind, at] = told;
        return [
          {
            id: `${kind}:${row.id}`,
            topic: 'tienda',
            kind,
            actors: [],
            others: 0,
            ref: row.id,
            // Qué lado es: el mismo aviso de cancelación llega a las dos partes.
            detail: buys ? 'compra' : 'venta',
            at: at.toISOString(),
          },
        ];
      });
    },
  };
}

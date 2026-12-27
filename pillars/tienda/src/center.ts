import type { CenterSource, Notice } from '@lumen/contracts';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orders } from './schema';
import { DAY_MS, statusOf, waitsForShop, type OrderRow } from './status';

/** Cuánto se sigue avisando de un pedido ya cerrado. */
const CLOSED_DAYS = 14;
const SHOWN = 100;

type Told = [kind: Notice['kind'], at: Date];

/** A quien compra: que va de camino, que la tienda no lo sirve, que discrepa o que se le devolvió. */
function forBuyer(row: OrderRow, now: Date): Told | null {
  if (row.cancelledAt)
    return row.cancelledBy === 'comprador' ? null : ['tienda.cancelled', row.cancelledAt];
  if (row.returnedAt) return ['tienda.refunded', row.returnedAt];
  if (row.disputedAt && !row.upheldAt) return ['tienda.disputed', row.disputedAt];
  return statusOf(row, now) === 'enviado' ? ['tienda.shipped', row.shippedAt!] : null;
}

/** A quien vende: lo que espera algo suyo, lo que le han cancelado y lo que ha cobrado. */
function forSeller(row: OrderRow, now: Date): Told | null {
  if (row.payoutId && row.settledAt) return ['tienda.paid', row.settledAt];
  if (row.cancelledAt)
    return row.cancelledBy === 'comprador' ? ['tienda.cancelled', row.cancelledAt] : null;
  if (!waitsForShop(row, now)) return null;
  if (row.claimedAt) return ['tienda.claim', row.claimedAt];
  return row.returnSentAt ? ['tienda.return', row.returnSentAt] : ['tienda.order', row.createdAt];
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

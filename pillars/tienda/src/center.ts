import type { CenterSource, Notice } from '@lumen/contracts';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { TiendaContext } from './context';
import { orders } from './schema';
import { statusOf } from './status';

/**
 * Lo que la Tienda aporta al centro del Núcleo (TRV-04): a quien compra, que su pedido va de camino;
 * a quien vende, los pedidos por enviar y las devoluciones por confirmar. Sin nombres ni productos.
 */
export function tiendaCenterSource(ctx: TiendaContext): CenterSource {
  return {
    topic: 'tienda',

    async notices({ accountId }): Promise<Notice[]> {
      const now = ctx.clock.now();
      const rows = await ctx.db
        .select()
        .from(orders)
        .where(
          and(
            or(eq(orders.buyerId, accountId), eq(orders.sellerId, accountId)),
            isNull(orders.refundId),
            isNull(orders.payoutId),
          ),
        );
      return rows.flatMap((row): Notice[] => {
        const status = statusOf(row, now);
        const notice = (kind: Notice['kind'], at: Date): Notice[] => [
          {
            id: `${kind}:${row.id}`,
            topic: 'tienda',
            kind,
            actors: [],
            others: 0,
            ref: row.id,
            detail: null,
            at: at.toISOString(),
          },
        ];
        if (row.buyerId === accountId) {
          return status === 'enviado' ? notice('tienda.shipped', row.shippedAt!) : [];
        }
        if (status === 'preparando') return notice('tienda.order', row.createdAt);
        return status === 'devolucion' ? notice('tienda.return', row.returnAskedAt!) : [];
      });
    },
  };
}

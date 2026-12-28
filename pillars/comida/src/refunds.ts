import { eachOrFail } from '@lumen/contracts';
import { and, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { orders } from './schema';

type OrderRow = typeof orders.$inferSelect;

/** Queda algo de este pedido por devolver. */
export const REFUND_DUE = or(
  and(gt(orders.refundCents, 0), isNull(orders.refundId)),
  and(isNotNull(orders.feeRefundKey), isNull(orders.feeRefundId)),
);

/**
 * Las devoluciones de un pedido: siempre de algo ya decidido y escrito en él, así que repetirlas no
 * devuelve dos veces.
 */
export class RefundService {
  constructor(private readonly ctx: ComidaContext) {}

  /**
   * Devuelve lo que toca de un pedido cancelado o reclamado. Un pedido solo puede ser una de las dos
   * cosas y la clave es el pedido: nunca se devuelve dos veces.
   */
  private async refund(row: OrderRow): Promise<void> {
    const { id: refundId } = await this.ctx.wallet.refund(row.ownerId, {
      movementId: row.paymentId,
      amountCents: row.refundCents,
      idempotencyKey: row.id,
    });
    await this.ctx.db.update(orders).set({ refundId }).where(eq(orders.id, row.id));
  }

  /** Devuelve el envío que se guardó para un grupo en el que al final no quedó nadie. */
  private async refundFee(row: OrderRow): Promise<void> {
    const { id: feeRefundId } = await this.ctx.wallet.refund(row.ownerId, {
      movementId: row.paymentId,
      amountCents: row.deliveryFeeCents,
      idempotencyKey: row.feeRefundKey!,
    });
    await this.ctx.db.update(orders).set({ feeRefundId }).where(eq(orders.id, row.id));
  }

  /**
   * La devolución de algo que ya ha quedado decidido y escrito. Si la Cartera falla ahora, la repite
   * `settle`: decir que ha fallado haría cancelar o contestar otra vez lo que ya está hecho.
   */
  async now(row: OrderRow): Promise<void> {
    await this.refund(row).catch(() => undefined);
  }

  async feesNow(rows: OrderRow[]): Promise<void> {
    for (const row of rows) await this.refundFee(row).catch(() => undefined);
  }

  /** Reintenta las devoluciones que quedaron a medias. Se llama cada hora desde el servidor. */
  async settle(): Promise<number> {
    const pending = await this.ctx.db.select().from(orders).where(REFUND_DUE);
    return eachOrFail(pending, async (row) => {
      if (row.refundCents && !row.refundId) await this.refund(row);
      if (row.feeRefundKey && !row.feeRefundId) await this.refundFee(row);
    });
  }
}

import {
  ISSUE_WINDOW_HOURS,
  LumenError,
  ORDER_ACCEPT_MINUTES,
  SETTLEMENT_COMMISSION_PERCENT,
  type Settlement,
  type SettlementList,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import type { ComidaContext, ComidaDb, ComidaTx } from './context';
import type { OwnerService } from './owners';
import { issues, orders, restaurants, settlements } from './schema';
import { timeline } from './timeline';

type OrderRow = typeof orders.$inferSelect;
type SettlementRow = typeof settlements.$inferSelect;

const HOUR_MS = 3_600_000;
const SHOWN = 50;
/** Pedidos que entran como mucho en una liquidación; el resto, en la siguiente. */
const BATCH = 5_000;

/**
 * Lo que el restaurante gana con un pedido: sus platos, menos lo devuelto al cliente. El envío no
 * es suyo. Si se canceló con la comida ya en cocina, los platos se le pagan igual (COM-38).
 */
export function earnedCents(order: OrderRow): number {
  if (!order.cancelledAt) return Math.max(0, order.subtotalCents - order.refundCents);
  const cooking = order.cancelledAt >= timeline(order).acceptedAt;
  return cooking && !order.rejected ? order.subtotalCents : 0;
}

/** La misma cuenta que `earnedCents`, en SQL: queda algo por cobrar. */
const EARNS = sql`(case when ${orders.cancelledAt} is null then ${orders.subtotalCents} > ${orders.refundCents}
  else not ${orders.rejected} and ${orders.cancelledAt} >= ${orders.createdAt} + make_interval(mins => ${ORDER_ACCEPT_MINUTES}) end)`;

/** Un pedido se liquida cuando ya no puede cambiar: cancelado, o entregado y sin plazo de reclamar. */
function closed(order: OrderRow, now: Date): boolean {
  if (order.cancelledAt) return true;
  return now.getTime() >= timeline(order).doneAt.getTime() + ISSUE_WINDOW_HOURS * HOUR_MS;
}

const view = (row: SettlementRow): Settlement => ({
  id: row.id,
  orders: row.orders,
  grossCents: row.grossCents,
  commissionCents: row.commissionCents,
  netCents: row.netCents,
  paid: !!row.payoutId,
  createdAt: row.createdAt.toISOString(),
});

/** En céntimos enteros y redondeando la comisión hacia abajo: el pico es para el restaurante. */
function totals(rows: OrderRow[]) {
  const grossCents = rows.reduce((sum, row) => sum + earnedCents(row), 0);
  const commissionCents = Math.floor((grossCents * SETTLEMENT_COMMISSION_PERCENT) / 100);
  return {
    orders: rows.length,
    grossCents,
    commissionCents,
    netCents: grossCents - commissionCents,
  };
}

/**
 * Liquidaciones (COM-29): el dueño cobra en su cuenta de LUMEN lo vendido, sin la comisión. Cada
 * pedido entra en una sola liquidación y el ingreso lleva su clave: reintentarlo no paga dos veces.
 */
export class SettlementService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly owners: OwnerService,
  ) {}

  /** Pedidos cerrados que aún no se han liquidado y dejan algo al restaurante. */
  private async due(db: ComidaDb | ComidaTx, restaurantId: string): Promise<OrderRow[]> {
    const now = this.ctx.clock.now();
    const disputed = db
      .select({ id: issues.orderId })
      .from(issues)
      .where(and(eq(issues.orderId, orders.id), inArray(issues.status, ['revision', 'soporte'])));
    const rows = await db
      .select()
      .from(orders)
      // Lo que no deja nada al restaurante (devuelto entero) no entra en el lote: si no, un lote de
      // pedidos así taparía para siempre los que sí hay que liquidar.
      // Lo que está en revisión espera: si se pagara y luego se devolviera, el dinero saldría dos veces.
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          isNull(orders.settlementId),
          EARNS,
          notExists(disputed),
        ),
      )
      .orderBy(orders.id)
      .limit(BATCH);
    return rows.filter((row) => closed(row, now) && earnedCents(row) > 0);
  }

  /** Queda algo por cobrar en uno de sus locales: ventas sin liquidar o liquidaciones sin ingresar. */
  async owes(
    ownerId: string,
    restaurantId?: string,
    db: ComidaDb | ComidaTx = this.ctx.db,
  ): Promise<boolean> {
    const venue = restaurantId ? eq(restaurants.id, restaurantId) : undefined;
    const [unpaid] = await db
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(eq(restaurants.ownerId, ownerId), venue, isNull(orders.settlementId), EARNS))
      .limit(1);
    if (unpaid) return true;
    const [stuck] = await db
      .select({ id: settlements.id })
      .from(settlements)
      .where(
        and(
          eq(settlements.payeeId, ownerId),
          isNull(settlements.payoutId),
          restaurantId ? eq(settlements.restaurantId, restaurantId) : undefined,
        ),
      )
      .limit(1);
    return !!stuck;
  }

  async list(ownerId: string, restaurantId: string): Promise<SettlementList> {
    await this.owners.owned(ownerId, restaurantId);
    const [due, rows] = await Promise.all([
      this.due(this.ctx.db, restaurantId),
      this.ctx.db
        .select()
        .from(settlements)
        .where(eq(settlements.restaurantId, restaurantId))
        .orderBy(desc(settlements.id))
        .limit(SHOWN),
    ]);
    const { orders: count, netCents } = totals(due);
    return { pending: { orders: count, netCents }, settlements: rows.map(view) };
  }

  /** Ingresa una liquidación ya escrita. La clave es su identificador: repetirlo no paga dos veces. */
  private async pay(row: SettlementRow, merchant: string): Promise<SettlementRow> {
    const { id: payoutId } = await this.ctx.wallet.payout(row.payeeId, {
      amountCents: row.netCents,
      merchant,
      idempotencyKey: row.id,
    });
    await this.ctx.db.update(settlements).set({ payoutId }).where(eq(settlements.id, row.id));
    return { ...row, payoutId };
  }

  /**
   * Liquida lo pendiente. Primero queda escrito qué pedidos entran y cuánto toca, y después se
   * ingresa: si la Cartera falla (o el dueño aún no tiene cuenta), la liquidación queda por
   * ingresar y la siguiente llamada la reintenta antes de crear otra.
   */
  async settle(ownerId: string, restaurantId: string): Promise<Settlement> {
    const restaurant = await this.owners.owned(ownerId, restaurantId);
    const [stuck] = await this.ctx.db
      .select()
      .from(settlements)
      .where(and(eq(settlements.restaurantId, restaurantId), isNull(settlements.payoutId)));
    if (stuck) return view(await this.pay(stuck, restaurant.name));
    const created = await this.ctx.db.transaction(async (tx) => {
      // El restaurante se bloquea para que dos liquidaciones a la vez no cojan los mismos pedidos.
      await tx.select().from(restaurants).where(eq(restaurants.id, restaurantId)).for('update');
      const due = await this.due(tx, restaurantId);
      if (!due.length) throw new LumenError('CONFLICT');
      const row: SettlementRow = {
        id: uuidv7(),
        restaurantId,
        payeeId: ownerId,
        ...totals(due),
        createdAt: this.ctx.clock.now(),
        payoutId: null,
      };
      await tx.insert(settlements).values(row);
      await tx
        .update(orders)
        .set({ settlementId: row.id })
        .where(
          inArray(
            orders.id,
            due.map((order) => order.id),
          ),
        );
      return row;
    });
    return view(await this.pay(created, restaurant.name));
  }
}

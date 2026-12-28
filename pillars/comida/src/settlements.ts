import {
  eachOrFail,
  LumenError,
  SETTLEMENT_COMMISSION_PERCENT,
  type Settlement,
  type SettlementList,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, not, or, sql, sum } from 'drizzle-orm';
import type { ComidaContext, ComidaDb, ComidaTx } from './context';
import type { GroupOrderService } from './groups';
import { DAY_MS } from './localtime';
import type { OwnerService } from './owners';
import { CLAIMED, orders, restaurants, settlements } from './schema';
import { isClosed } from './timeline';

type OrderRow = typeof orders.$inferSelect;
type SettlementRow = typeof settlements.$inferSelect;

const SHOWN = 50;
/** Pedidos que entran como mucho en una liquidación; el resto, en la siguiente. */
const BATCH = 5_000;
/** Pasado este tiempo, un pedido ya no se puede reclamar, tarde lo que tarde en llegar. */
const RECENT_MS = 3 * DAY_MS;

/**
 * Lo que el restaurante gana con un pedido: sus platos, menos lo devuelto al cliente. El envío no
 * es suyo. Si se canceló con la comida ya en cocina, los platos se le pagan igual (COM-38).
 */
export function earnedCents(order: OrderRow): number {
  const returnsFee = order.cancelledAt && !order.feeKept;
  const kept = (returnsFee ? order.totalCents : order.subtotalCents) - order.refundCents;
  return Math.max(0, Math.min(order.subtotalCents, kept));
}

/** El envío guardado para un grupo que se quedó sin nadie: se devuelve aparte (R9A-01). */
export const feeBackCents = (order: OrderRow) => (order.feeRefundKey ? order.deliveryFeeCents : 0);

/** Lo que se queda LUMEN de un pedido además de la comisión: el envío que no se devolvió. */
export const deliveryCents = (order: OrderRow) =>
  Math.max(0, order.totalCents - order.refundCents - feeBackCents(order) - earnedCents(order));

/** Se canceló, pero su envío lo sigue usando el resto del grupo. */
const isFeeInUse = (order: OrderRow) => order.feeKept && !order.feeRefundKey;

/** La misma cuenta que `feeBackCents`, en SQL. */
const FEE_BACK = sql`(case when ${orders.feeRefundKey} is null then 0 else ${orders.deliveryFeeCents} end)`;
/** La misma cuenta que `earnedCents`, en SQL. */
export const EARNED = sql`greatest(0, least(${orders.subtotalCents}, (case when ${orders.cancelledAt} is not null and not ${orders.feeKept} then ${orders.totalCents} else ${orders.subtotalCents} end) - ${orders.refundCents}))`;
/** La misma cuenta que `deliveryCents`, en SQL. */
export const DELIVERY = sql`greatest(0, ${orders.totalCents} - ${orders.refundCents} - ${FEE_BACK} - ${EARNED})`;
/** Queda algo por cobrar. */
const EARNS = sql`${EARNED} > 0`;

/** Queda algo del pedido sin devolver, aunque solo sea el envío. */
const KEEPS = sql`${orders.totalCents} > ${orders.refundCents} + ${FEE_BACK}`;

const view = (row: SettlementRow, shippingCents = 0): Settlement => ({
  id: row.id,
  orders: row.orders,
  grossCents: row.grossCents,
  commissionCents: row.commissionCents,
  netCents: row.netCents,
  ...(shippingCents ? { shippingCents } : {}),
  paid: !!row.payoutId,
  createdAt: row.createdAt.toISOString(),
});

/** En céntimos enteros y redondeando la comisión hacia abajo: el pico es para el restaurante. */
function totals(rows: OrderRow[]) {
  const grossCents = rows.reduce((sum, row) => sum + earnedCents(row), 0);
  const commissionCents = Math.floor((grossCents * SETTLEMENT_COMMISSION_PERCENT) / 100);
  return {
    orders: rows.filter((row) => earnedCents(row) > 0).length,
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
    private readonly groups: GroupOrderService,
  ) {}

  /**
   * Pedidos cerrados que aún no se han liquidado, sin reclamar, y dejan algo al restaurante o, si
   * solo queda el envío, a LUMEN.
   */
  private async due(db: ComidaDb | ComidaTx, restaurantId: string) {
    const now = this.ctx.clock.now();
    const rows = await db
      .select()
      .from(orders)
      // Lo que no deja nada a nadie (devuelto entero) no entra en el lote: si no, un
      // lote de pedidos así taparían para siempre los que sí hay que liquidar.
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          isNull(orders.settlementId),
          KEEPS,
          not(CLAIMED),
        ),
      )
      .orderBy(orders.id)
      .limit(BATCH);
    // Mientras alguna parte del grupo se pueda ir o reclamar, ese envío aún puede tener que devolverse.
    const changing = await this.groups.changing(
      rows.filter(isFeeInUse).flatMap((row) => row.groupId ?? []),
      db,
    );
    const isFinal = (row: OrderRow) =>
      isClosed(row, now) && !(isFeeInUse(row) && changing.has(row.groupId!));
    return {
      due: rows.filter((row) => isFinal(row) && (earnedCents(row) > 0 || deliveryCents(row) > 0)),
      more: rows.length === BATCH,
    };
  }

  async list(ownerId: string, restaurantId: string, before?: string): Promise<SettlementList> {
    const { name } = await this.owners.owned(ownerId, restaurantId, true);
    const now = this.ctx.clock.now();
    const [{ due, more }, unsettled, rows] = await Promise.all([
      this.due(this.ctx.db, restaurantId),
      this.ctx.db
        .select({ order: orders, disputed: sql<boolean>`${CLAIMED}` })
        .from(orders)
        // Lo que no está en la tanda ni reclamado solo puede ser reciente: se puede contar entero.
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            isNull(orders.settlementId),
            EARNS,
            or(CLAIMED, gt(orders.createdAt, new Date(now.getTime() - RECENT_MS))),
          ),
        ),
      this.ctx.db
        .select()
        .from(settlements)
        .where(
          and(
            eq(settlements.restaurantId, restaurantId),
            before ? lt(settlements.id, before) : undefined,
          ),
        )
        .orderBy(desc(settlements.id))
        .limit(SHOWN + 1),
    ]);
    const ready = new Set(due.map((order) => order.id));
    const page = rows.slice(0, SHOWN);
    // Con más de una tanda, lo ya cerrado que no cabe en esta se cobra en la siguiente.
    const later = unsettled.filter(
      ({ order, disputed }) => !ready.has(order.id) && (disputed || !more || !isClosed(order, now)),
    );
    const summary = (list: OrderRow[]) => {
      const { orders: count, netCents } = totals(list);
      return { orders: count, netCents };
    };
    const sold = (disputed: boolean) =>
      summary(later.filter((row) => row.disputed === disputed).map(({ order }) => order));
    return {
      restaurantName: name,
      pending: summary(due),
      waiting: sold(false),
      disputed: sold(true),
      ...(more ? { more: true as const } : {}),
      settlements: await this.views(page),
      ...(rows.length > SHOWN ? { next: page.at(-1)!.id } : {}),
    };
  }

  /** Con los envíos que LUMEN se quedó en cada una, que no son ventas del restaurante (R5A-01). */
  private async views(rows: SettlementRow[]): Promise<Settlement[]> {
    const ids = rows.map(({ id }) => id);
    const sums = await this.ctx.db
      .select({ id: orders.settlementId, cents: sum(DELIVERY) })
      .from(orders)
      .where(inArray(orders.settlementId, ids))
      .groupBy(orders.settlementId);
    const shipping = new Map(sums.map(({ id, cents }) => [id, Number(cents)]));
    return rows.map((row) => view(row, shipping.get(row.id)));
  }

  /**
   * Antes de una baja: se ingresa lo que ya se puede liquidar de sus restaurantes, porque después no
   * habría a quién. Con ventas que aún pueden cambiar, o sin cuenta donde ingresarlo, no hay baja.
   */
  async cashOut(ownerId: string): Promise<void> {
    const own = await this.ctx.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    for (const { id } of own) {
      while (await this.owes(id)) {
        await this.settle(ownerId, id).catch((error: unknown) => {
          throw error instanceof LumenError ? new LumenError('ORDERS_OPEN') : error;
        });
      }
    }
  }

  /** Si queda algo de este restaurante por ingresar, se pueda ya o no. */
  async owes(restaurantId: string, db: ComidaDb | ComidaTx = this.ctx.db): Promise<boolean> {
    const [[stuck], [sold]] = await Promise.all([
      db
        .select({ id: settlements.id })
        .from(settlements)
        .where(and(eq(settlements.restaurantId, restaurantId), isNull(settlements.payoutId)))
        .limit(1),
      db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.restaurantId, restaurantId), isNull(orders.settlementId), EARNS))
        .limit(1),
    ]);
    return !!stuck || !!sold;
  }

  /** Lo cobrado que aún no se ha devuelto ni ingresado: tiene que estar en la cuenta `comercios`. */
  async heldCents(): Promise<number> {
    const [row] = await this.ctx.db
      .select({
        total: sql<string>`coalesce(sum(${orders.totalCents} - (case when ${orders.refundId} is null then 0 else ${orders.refundCents} end) - (case when ${orders.feeRefundId} is null then 0 else ${orders.deliveryFeeCents} end)), 0)`,
      })
      .from(orders)
      .leftJoin(settlements, eq(settlements.id, orders.settlementId))
      .where(isNull(settlements.payoutId));
    return Number(row!.total);
  }

  /** Ingresa una liquidación ya escrita. La clave es su identificador: repetirlo no paga dos veces. */
  private async pay(row: SettlementRow, merchant: string): Promise<SettlementRow> {
    // Cerrada por estafa, como si no tuviera dónde cobrar: espera a que soporte lo apruebe.
    if ((await this.ctx.fundsHeldAmong([row.payeeId])).size) throw new LumenError('NOT_FOUND');
    const included = await this.ctx.db.select().from(orders).where(eq(orders.settlementId, row.id));
    const { id: payoutId } = await this.ctx.wallet.payout(row.payeeId, {
      amountCents: row.netCents,
      feeCents: included.reduce((sum, order) => sum + deliveryCents(order), row.commissionCents),
      merchant,
      idempotencyKey: row.id,
    });
    await this.ctx.db.update(settlements).set({ payoutId }).where(eq(settlements.id, row.id));
    return { ...row, payoutId };
  }

  /**
   * Ingresa las liquidaciones escritas que se quedaron a medias (R10A-06). Se llama cada hora. Si el
   * dueño aún no tiene cuenta de Banco no es un fallo: se ingresan cuando la abra.
   */
  async settlePayouts(): Promise<number> {
    const unpaid = await this.ctx.db
      .select({ row: settlements, merchant: restaurants.name })
      .from(settlements)
      .innerJoin(restaurants, eq(restaurants.id, settlements.restaurantId))
      .where(isNull(settlements.payoutId));
    return eachOrFail(unpaid, async ({ row, merchant }) => {
      await this.pay(row, merchant).catch((error: unknown) => {
        if (!(error instanceof LumenError && error.code === 'NOT_FOUND')) throw error;
      });
    });
  }

  /**
   * Con la cuenta cerrada nadie puede entrar a pedir la liquidación: lo vendido se ingresa solo cuando
   * acaba el plazo para reclamar. Se llama cada hora; lo de una estafa espera a soporte.
   */
  async settleClosed(): Promise<number> {
    const owing = await this.ctx.db
      .selectDistinct({ id: restaurants.id, ownerId: restaurants.ownerId })
      .from(restaurants)
      .innerJoin(orders, eq(orders.restaurantId, restaurants.id))
      .where(
        and(restaurants.active, isNotNull(restaurants.ownerId), isNull(orders.settlementId), EARNS),
      );
    const owners = [...new Set(owing.map(({ ownerId }) => ownerId!))];
    const [closed, held] = await Promise.all([
      this.ctx.closedAmong(owners),
      this.ctx.fundsHeldAmong(owners),
    ]);
    const venues = owing.filter(({ ownerId }) => closed.has(ownerId!) && !held.has(ownerId!));
    return eachOrFail(venues, async ({ id, ownerId }) => {
      // Aún no hay nada cerrado, o no tiene cuenta de Banco donde ingresarlo.
      await this.settle(ownerId!, id).catch((error: unknown) => {
        if (!(error instanceof LumenError)) throw error;
      });
    });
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
    if (stuck) return (await this.views([await this.pay(stuck, restaurant.name)]))[0]!;
    const created = await this.ctx.db.transaction(async (tx) => {
      // El restaurante se bloquea para que dos liquidaciones a la vez no cojan los mismos pedidos.
      await tx.select().from(restaurants).where(eq(restaurants.id, restaurantId)).for('update');
      // Y los pedidos: reclamar bloquea el suyo, así que lo que se lee después ya cuenta cada reclamo.
      const ids = (await this.due(tx, restaurantId)).due.map((order) => order.id);
      const locked = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(inArray(orders.id, ids))
        .orderBy(orders.id)
        .for('update');
      const mine = new Set(locked.map((order) => order.id));
      const due = (await this.due(tx, restaurantId)).due.filter((order) => mine.has(order.id));
      if (!totals(due).netCents) throw new LumenError('CONFLICT');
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
    return (await this.views([await this.pay(created, restaurant.name)]))[0]!;
  }
}

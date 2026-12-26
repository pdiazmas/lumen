import {
  eachOrFail,
  AD_COMMISSION_PERCENT,
  LumenError,
  SHOP_COMMISSION_PERCENT,
  type CartItem,
  type MovementPlace,
  type PurchaseCreate,
  type PurchaseLine,
  type ShopOrder,
  type ShopOrderItem,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { CatalogService } from './catalog';
import type { TiendaContext, TiendaTx } from './context';
import { orderItems, orders, products, purchases, variants } from './schema';
import {
  netOf,
  overdue,
  payable,
  returnUntil,
  shipBy,
  statusOf,
  totalOf,
  type OrderRow,
} from './status';

type PurchaseRow = typeof purchases.$inferSelect;
type Line = PurchaseLine & { item: CartItem };

/** Un pago a medias más viejo que esto ya no lo está terminando nadie. */
const INTENT_MS = 10 * 60_000;
/** Lo que puede tardar en acabar un cobro del que ya se fue quien pagaba (R10A-04). */
const RUNNING_MS = 60_000;
const LISTED = 100;
const percent = (cents: number, rate: number) => Math.round((cents * rate) / 100);
const amount = (lines: Line[]) =>
  lines.reduce((sum, line) => sum + line.item.priceCents * line.quantity, 0);

/** Reparte la compra por tiendas: sale un pedido de cada una, con su envío. */
function byShop(lines: Line[]): Line[][] {
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const group = groups.get(line.item.shop.id);
    if (group) group.push(line);
    else groups.set(line.item.shop.id, [line]);
  }
  return [...groups.values()];
}

/** Lo que cobra LUMEN de unos productos; el envío va entero a la tienda. */
function commissions(lines: Line[], ads: Map<string, string>) {
  const fromAds = lines.filter((line) => line.adId && ads.get(line.adId) === line.item.productId);
  return {
    commissionCents: percent(amount(lines), SHOP_COMMISSION_PERCENT),
    adCommissionCents: percent(amount(fromAds), AD_COMMISSION_PERCENT),
  };
}

/**
 * Compras y pedidos. El dinero se mueve solo por la Cartera y siempre con la misma clave para el
 * mismo movimiento, así que repetir un paso no cobra ni devuelve dos veces.
 */
export class ShopOrderService {
  constructor(
    private readonly ctx: TiendaContext,
    private readonly catalog: CatalogService,
  ) {}

  /** `ads`: qué producto vende cada anuncio de la compra que sigue en marcha (EMP-06). */
  async purchase(
    buyerId: string,
    input: PurchaseCreate,
    ads: Map<string, string>,
  ): Promise<ShopOrder[]> {
    const { idempotencyKey } = input;
    const known = await this.purchaseBy(buyerId, idempotencyKey);
    if (known?.voidedAt) throw new LumenError('CONFLICT');
    if (known?.paymentId) return this.ofPurchase(known.id);

    const groups = byShop(await this.priced(buyerId, input.lines));
    const shipping = groups.reduce((sum, [line]) => sum + line!.item.shop.shippingCents, 0);
    const totalCents = groups.reduce((sum, lines) => sum + amount(lines), shipping);
    if (totalCents !== input.expectedTotalCents) throw new LumenError('CONFLICT');

    await this.ctx.db
      .insert(purchases)
      .values({
        id: uuidv7(),
        buyerId,
        idempotencyKey,
        totalCents,
        createdAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing();
    const intent = (await this.purchaseBy(buyerId, idempotencyKey))!;
    if (intent.totalCents !== totalCents) throw new LumenError('CONFLICT');
    const payment = await this.ctx.wallet
      .charge(buyerId, {
        amountCents: totalCents,
        merchant: groups.length === 1 ? groups[0]![0]!.item.shop.name : 'LUMEN Tienda',
        idempotencyKey,
      })
      .catch(async (error: unknown) => {
        // Con un «no» de Banco no queda nada a medias. Con otro fallo puede haberse cobrado: lo mira
        // el repaso de cada hora.
        const isRefused = error instanceof LumenError;
        if (isRefused && !(await this.ctx.wallet.findCharge(buyerId, idempotencyKey))) {
          await this.ctx.db
            .delete(purchases)
            .where(
              and(
                eq(purchases.id, intent.id),
                isNull(purchases.paymentId),
                isNull(purchases.voidedAt),
              ),
            );
        }
        throw error;
      });
    try {
      await this.ctx.db.transaction((tx) => this.place(tx, intent, payment.id, input, groups, ads));
    } catch (error) {
      // Se ha agotado mientras pagaba: la compra no existe y el dinero vuelve.
      await this.void(intent);
      throw error;
    }
    return this.ofPurchase(intent.id);
  }

  /**
   * Los pedidos de la compra hecha con una clave, para quien se quedó sin respuesta al pagar.
   * Mientras se está cobrando aún no se sabe: decir que no hay nada haría pagar otra.
   */
  async placedWith(buyerId: string, idempotencyKey: string): Promise<string[]> {
    const purchase = await this.purchaseBy(buyerId, idempotencyKey);
    if (!purchase || purchase.voidedAt) return [];
    if (!purchase.paymentId) {
      const age = this.ctx.clock.now().getTime() - purchase.createdAt.getTime();
      if (age < RUNNING_MS) throw new LumenError('CONFLICT');
      return [];
    }
    return (await this.ofPurchase(purchase.id)).map((order) => order.id);
  }

  private async purchaseBy(buyerId: string, key: string): Promise<PurchaseRow | undefined> {
    const [row] = await this.ctx.db
      .select()
      .from(purchases)
      .where(and(eq(purchases.buyerId, buyerId), eq(purchases.idempotencyKey, key)));
    return row;
  }

  /** Cada línea con su precio de ahora; si algo ya no se vende o no queda, la compra no sigue. */
  private async priced(buyerId: string, lines: PurchaseLine[]): Promise<Line[]> {
    const items = await this.catalog.cart(
      buyerId,
      lines.map((line) => line.variantId),
    );
    const known = new Map(items.map((item) => [item.variantId, item]));
    return lines.map((line) => {
      const item = known.get(line.variantId);
      if (!item || item.stock < line.quantity) throw new LumenError('CONFLICT');
      if (item.shop.mine) throw new LumenError('FORBIDDEN');
      return { ...line, item };
    });
  }

  private async place(
    tx: TiendaTx,
    { id: purchaseId, buyerId }: PurchaseRow,
    paymentId: string,
    { recipient, address }: PurchaseCreate,
    groups: Line[][],
    ads: Map<string, string>,
  ): Promise<void> {
    const [row] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, purchaseId))
      .for('update');
    if (!row || row.voidedAt) throw new LumenError('CONFLICT');
    // La misma compra enviada dos veces a la vez: la otra ya la ha dejado hecha.
    if (row.paymentId) return;
    await tx.update(purchases).set({ paymentId }).where(eq(purchases.id, purchaseId));
    await this.takeStock(tx, groups.flat());
    const createdAt = this.ctx.clock.now();
    for (const lines of groups) {
      const { shop } = lines[0]!.item;
      const id = uuidv7();
      await tx.insert(orders).values({
        id,
        purchaseId,
        buyerId,
        shopId: shop.id,
        sellerId: await this.catalog.sellerOf(tx, shop.id),
        shopName: shop.name,
        recipient,
        address,
        subtotalCents: amount(lines),
        shippingCents: shop.shippingCents,
        ...commissions(lines, ads),
        createdAt,
      });
      await tx.insert(orderItems).values(
        lines.map(({ item, quantity }) => ({
          orderId: id,
          variantId: item.variantId,
          productId: item.productId,
          name: item.productName,
          variantName: item.variantName,
          photoId: item.photoId,
          quantity,
          unitPriceCents: item.priceCents,
        })),
      );
    }
  }

  /** Aparta las unidades. Siempre en el mismo orden, para que dos compras no se bloqueen. */
  private async takeStock(tx: TiendaTx, lines: Line[]): Promise<void> {
    const ordered = [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const { variantId, quantity } of ordered) {
      const taken = await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${quantity}` })
        .where(and(eq(variants.id, variantId), gte(variants.stock, quantity)))
        .returning({ id: variants.id });
      if (!taken.length) throw new LumenError('CONFLICT');
    }
    const sales = ordered.map(({ item, quantity }) => ({ productId: item.productId, quantity }));
    await this.countSold(tx, sales, 1);
  }

  private async countSold(
    tx: TiendaTx,
    items: { productId: string; quantity: number }[],
    sign: 1 | -1,
  ): Promise<void> {
    const ordered = [...items].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const { productId, quantity } of ordered) {
      await tx
        .update(products)
        .set({ sold: sql`greatest(0, ${products.sold} + ${sign * quantity})` })
        .where(eq(products.id, productId));
    }
  }

  /** Anula un pago que no llegó a ser pedido y devuelve lo cobrado, si se cobró. */
  private async void(purchase: PurchaseRow): Promise<void> {
    const { id, buyerId, idempotencyKey } = purchase;
    const [voided] = await this.ctx.db
      .update(purchases)
      .set({ voidedAt: this.ctx.clock.now() })
      .where(and(eq(purchases.id, id), isNull(purchases.paymentId)))
      .returning();
    if (!voided) return;
    const charge = await this.ctx.wallet.findCharge(buyerId, idempotencyKey);
    if (charge) {
      await this.ctx.wallet.refund(buyerId, {
        movementId: charge.id,
        amountCents: charge.amountCents,
        idempotencyKey: id,
      });
    }
    await this.ctx.db.update(purchases).set({ settled: true }).where(eq(purchases.id, id));
  }

  /* ---------- Ver ---------- */

  async itemsOf(orderIds: string[]): Promise<Map<string, ShopOrderItem[]>> {
    const byOrder = new Map<string, ShopOrderItem[]>(orderIds.map((id) => [id, []]));
    if (!orderIds.length) return byOrder;
    const rows = await this.ctx.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds));
    for (const row of rows) {
      byOrder.get(row.orderId)!.push({
        productId: row.productId,
        name: row.name,
        variantName: row.variantName,
        photoId: row.photoId,
        quantity: row.quantity,
        unitPriceCents: row.unitPriceCents,
      });
    }
    return byOrder;
  }

  private async views(rows: OrderRow[]): Promise<ShopOrder[]> {
    const items = await this.itemsOf(rows.map((row) => row.id));
    const now = this.ctx.clock.now();
    return rows.map((row) => ({
      ...orderView(row, items.get(row.id)!, now),
      shopId: row.shopId,
      shopName: row.shopName,
      shipBy: shipBy(row).toISOString(),
      returnUntil: returnUntil(row, now)?.toISOString() ?? null,
      refundedCents: row.refundId ? totalOf(row) : 0,
    }));
  }

  private async ofPurchase(purchaseId: string): Promise<ShopOrder[]> {
    return this.views(
      await this.ctx.db.select().from(orders).where(eq(orders.purchaseId, purchaseId)),
    );
  }

  async list(buyerId: string, max = LISTED): Promise<ShopOrder[]> {
    return this.views(
      await this.ctx.db
        .select()
        .from(orders)
        .where(eq(orders.buyerId, buyerId))
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(max),
    );
  }

  /** El pedido que se pagó o se devolvió con un movimiento, o la venta que se cobró con él. */
  async ofMovement(accountId: string, movementId: string): Promise<MovementPlace | null> {
    const found = await this.ctx.db
      .select({ id: orders.id, payoutId: orders.payoutId })
      .from(orders)
      .innerJoin(purchases, eq(purchases.id, orders.purchaseId))
      .where(
        or(
          and(
            eq(orders.buyerId, accountId),
            or(eq(purchases.paymentId, movementId), eq(orders.refundId, movementId)),
          ),
          and(eq(orders.sellerId, accountId), eq(orders.payoutId, movementId)),
        ),
      );
    const [first, second] = found;
    if (!first) return null;
    if (first.payoutId === movementId) return { pillar: 'tienda', kind: 'ventas', id: null };
    // Una compra en varias tiendas es un solo cobro con un pedido por tienda.
    return second
      ? { pillar: 'tienda', kind: 'pedidos', id: null }
      : { pillar: 'tienda', kind: 'pedido', id: first.id };
  }

  async get(buyerId: string, id: string): Promise<ShopOrder> {
    const [row] = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.buyerId, buyerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return (await this.views([row]))[0]!;
  }

  /* ---------- Cambiar de estado ---------- */

  /** Cambia un pedido con su fila bloqueada: `next` ve lo último y dice qué cambia, o falla. */
  async change(
    id: string,
    next: (row: OrderRow, now: Date) => Partial<OrderRow>,
  ): Promise<OrderRow> {
    const changed = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      const patch = next(row, this.ctx.clock.now());
      // Lo ya ingresado a quien vende no se puede además devolver.
      if (row.payoutId && (patch.cancelledAt || patch.returnedAt)) throw new LumenError('CONFLICT');
      if (patch.cancelledAt || patch.returnedAt) await this.giveBack(tx, id, !!patch.cancelledAt);
      const [after] = await tx.update(orders).set(patch).where(eq(orders.id, id)).returning();
      return after!;
    });
    // El pedido ya está cerrado: si la Cartera falla ahora, la devolución la repite `settle`.
    if (changed.cancelledAt || changed.returnedAt)
      await this.refund(changed).catch(() => undefined);
    return changed;
  }

  /** Deja de contar como venta; lo que no llegó a salir vuelve además a las existencias. */
  private async giveBack(tx: TiendaTx, orderId: string, restock: boolean): Promise<void> {
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    if (restock) {
      for (const item of [...items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
        await tx
          .update(variants)
          .set({ stock: sql`${variants.stock} + ${item.quantity}` })
          .where(eq(variants.id, item.variantId));
      }
    }
    await this.countSold(tx, items, -1);
  }

  /** Devuelve el pedido entero. Si la Cartera falla, lo reintenta el repaso de cada hora. */
  private async refund(row: OrderRow): Promise<void> {
    if (row.refundId) return;
    const [purchase] = await this.ctx.db
      .select({ paymentId: purchases.paymentId })
      .from(purchases)
      .where(eq(purchases.id, row.purchaseId));
    const paid = await this.ctx.wallet.refund(row.buyerId, {
      movementId: purchase!.paymentId!,
      amountCents: totalOf(row),
      idempotencyKey: row.id,
    });
    await this.ctx.db.update(orders).set({ refundId: paid.id }).where(eq(orders.id, row.id));
  }

  private async byBuyer(
    buyerId: string,
    id: string,
    next: (row: OrderRow, now: Date) => Partial<OrderRow>,
  ): Promise<ShopOrder> {
    await this.change(id, (row, now) => {
      if (row.buyerId !== buyerId) throw new LumenError('NOT_FOUND');
      return next(row, now);
    });
    return this.get(buyerId, id);
  }

  cancel(buyerId: string, id: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      if (statusOf(row, now) !== 'preparando') throw new LumenError('CONFLICT');
      return { cancelledAt: now };
    });
  }

  receive(buyerId: string, id: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      if (statusOf(row, now) !== 'enviado') throw new LumenError('CONFLICT');
      return { deliveredAt: now };
    });
  }

  /** Desistimiento: 14 días desde la entrega, sin tener que dar motivos (CUM-09). */
  askReturn(buyerId: string, id: string, returnText: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      if (!returnUntil(row, now)) throw new LumenError('CONFLICT');
      return { returnAskedAt: now, returnText };
    });
  }

  /* ---------- Cada hora ---------- */

  /**
   * Cierra lo que ha vencido, devuelve lo pendiente e ingresa a cada tienda lo que ya no se puede
   * devolver. Un pedido que falla no frena a los demás. Devuelve cuántos han quedado sin resolver.
   */
  async settle(): Promise<void> {
    const now = this.ctx.clock.now();
    const stale = await this.ctx.db
      .select()
      .from(purchases)
      .where(
        and(
          isNull(purchases.paymentId),
          eq(purchases.settled, false),
          lt(purchases.createdAt, new Date(now.getTime() - INTENT_MS)),
        ),
      );
    const open = await this.ctx.db
      .select()
      .from(orders)
      .where(and(isNull(orders.refundId), isNull(orders.payoutId)));
    await eachOrFail(
      [
        ...stale.map((purchase) => () => this.void(purchase)),
        ...open.map((row) => () => this.settleOrder(row, now)),
      ],
      (work) => work(),
    );
  }

  private async settleOrder(row: OrderRow, now: Date): Promise<void> {
    if (row.cancelledAt || row.returnedAt) return this.refund(row);
    if (overdue(row, now)) {
      await this.change(row.id, (latest) => {
        const what = overdue(latest, now);
        if (what === 'cancelar') return { cancelledAt: now };
        if (what === 'devolver') return { returnedAt: now };
        throw new LumenError('CONFLICT');
      });
      return;
    }
    // También con una medida: es dinero ya ganado, que se queda en su cuenta (MED-06, EST3-03).
    if (!payable(row, now)) return;
    // Con la fila bloqueada: mientras se ingresa no se puede devolver.
    await this.ctx.db.transaction(async (tx) => {
      const [latest] = await tx.select().from(orders).where(eq(orders.id, row.id)).for('update');
      if (!latest || latest.payoutId || !payable(latest, now)) return;
      const paid = await this.ctx.wallet.payout(latest.sellerId, {
        amountCents: netOf(latest),
        feeCents: latest.commissionCents + latest.adCommissionCents,
        merchant: 'LUMEN Tienda',
        idempotencyKey: latest.id,
      });
      await tx.update(orders).set({ payoutId: paid.id }).where(eq(orders.id, latest.id));
    });
  }

  /** Lo cobrado que aún no se ha devuelto ni ingresado: tiene que estar en la cuenta `comercios`. */
  async heldCents(): Promise<number> {
    const open = await this.ctx.db
      .select()
      .from(orders)
      .where(and(isNull(orders.refundId), isNull(orders.payoutId)));
    return open.reduce((sum, row) => sum + totalOf(row), 0);
  }

  /**
   * Antes de una baja: con dinero por devolverle o por ingresarle no se cierra la cuenta, porque se
   * quedaría sin dueño (EST-45). Lo ya enviado a quien compra no la impide: solo pierde la devolución.
   */
  async assertSettled(accountId: string): Promise<void> {
    const now = this.ctx.clock.now();
    // Un cobro a medias puede tener que volver.
    const [unpaid] = await this.ctx.db
      .select({ id: purchases.id })
      .from(purchases)
      .where(
        and(
          eq(purchases.buyerId, accountId),
          isNull(purchases.paymentId),
          eq(purchases.settled, false),
        ),
      )
      .limit(1);
    const open = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          or(eq(orders.buyerId, accountId), eq(orders.sellerId, accountId)),
          isNull(orders.refundId),
          isNull(orders.payoutId),
        ),
      );
    const owed = open.some((row) => {
      const status = statusOf(row, now);
      const refunding = status === 'cancelado' || status === 'devuelto';
      if (row.sellerId === accountId) return !refunding;
      return refunding || status === 'preparando' || status === 'devolucion';
    });
    if (owed || unpaid) throw new LumenError('ORDERS_OPEN');
  }

  /** Baja: lo que no ha salido se cancela y los pedidos cerrados pierden los datos de entrega. */
  async purge(accountId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const own = await this.ctx.db.select().from(orders).where(eq(orders.buyerId, accountId));
    const sold = await this.ctx.db.select().from(orders).where(eq(orders.sellerId, accountId));
    for (const row of [...own, ...sold]) {
      if (statusOf(row, now) === 'preparando')
        await this.change(row.id, () => ({ cancelledAt: now }));
    }
    await this.ctx.db
      .update(orders)
      .set({ recipient: '', address: '', returnText: '' })
      .where(eq(orders.buyerId, accountId));
  }
}

/** Lo que ven igual quien compra y quien vende. */
export const orderView = (row: OrderRow, items: ShopOrderItem[], now: Date) => ({
  id: row.id,
  status: statusOf(row, now),
  items,
  recipient: row.recipient,
  address: row.address,
  subtotalCents: row.subtotalCents,
  shippingCents: row.shippingCents,
  totalCents: totalOf(row),
  tracking: row.tracking,
  createdAt: row.createdAt.toISOString(),
});

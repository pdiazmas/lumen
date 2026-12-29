import {
  eachOrFail,
  AD_COMMISSION_PERCENT,
  LumenError,
  ORDERS_PAGE,
  PRODUCT_STOCK_MAX,
  SHIP_LIMIT_DAYS,
  SHOP_COMMISSION_PERCENT,
  CLAIM_HISTORY_DAYS,
  historyById,
  SILENT_REFUND_DAYS,
  SILENT_REFUNDS_MAX,
  type CartItem,
  type MovementPlace,
  type PurchaseCreate,
  type PurchaseLine,
  type ReturnRequest,
  type ShopOrder,
  type ShopOrderItem,
  type ShopOrderPage,
  type StaffShopAnswer,
  type StaffShopOrder,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  min,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { CatalogService } from './catalog';
import type { TiendaContext, TiendaTx } from './context';
import type { PhotoService } from './photos';
import { orderItems, orders, products, purchases, reviews, shops, variants } from './schema';
import {
  canClaim,
  canReopen,
  canReview,
  claimFrom,
  DAY_MS,
  deadlineOf,
  deliveryOf,
  netOf,
  overdue,
  payable,
  promisedDay,
  isDecided,
  reviewUntil,
  returnLapsedAt,
  returnUntil,
  shipBy,
  statusOf,
  totalOf,
  type OrderRow,
} from './status';

type PurchaseRow = typeof purchases.$inferSelect;
type Line = PurchaseLine & { item: CartItem };
/** Qué cambia en un pedido; nulo si ya estaba así, para que repetir una acción no falle. */
type Patch = Partial<OrderRow> | null;
type Next = (row: OrderRow, now: Date, tx: TiendaTx) => Patch | Promise<Patch>;
/** Un pedido para el equipo: de quién es cada parte lo cambia el servidor por su nombre. */
type StaffRow = Omit<StaffShopOrder, 'buyer' | 'seller'> & { buyerId: string; sellerId: string };
/** De qué son unos pedidos: de un producto, de una tienda entera o de una persona, compre o venda. */
export type SoldOf = { productId: string } | { shopId: string } | { accountId: string };
/** El anuncio que trajo a quien compra hasta cada producto, por identificador del producto (EMP-06). */
export type AdsOfProducts = (productIds: string[]) => Promise<Map<string, string>>;

/** Un pago a medias más viejo que esto ya no lo está terminando nadie. */
const INTENT_MS = 10 * 60_000;
/** Lo que puede tardar en acabar un cobro del que ya se fue quien pagaba (R10A-04). */
const RUNNING_MS = 60_000;
/** Compras que una persona puede cancelar en un día antes de tener que esperar para hacer otra. */
const CANCELLED_PER_DAY = 5;
/** Días que se guardan la dirección y lo escrito en un pedido desde que se cierra. */
const DELIVERY_DATA_DAYS = 90;
const STAFF_SHOWN = 100;
/** Lo personal de un pedido, que se borra al cabo de un tiempo o con la cuenta. */
const NO_DELIVERY_TEXT = {
  recipient: '',
  address: '',
  claimText: '',
  returnText: '',
  returnTracking: '',
  returnAddress: '',
  disputeText: '',
  decisionText: '',
};
const NO_DELIVERY_DATA = { ...NO_DELIVERY_TEXT, claimPhotoIds: [] };
/** Alguno de esos datos sigue ahí: también lo que la otra parte escribió tras una baja. */
const HAS_DELIVERY_DATA = or(
  ...(Object.keys(NO_DELIVERY_TEXT) as (keyof typeof NO_DELIVERY_TEXT)[]).map((name) =>
    ne(orders[name], ''),
  ),
  sql`cardinality(${orders.claimPhotoIds}) > 0`,
);
/** Lo que decide el equipo y aún no ha decidido. */
const DISPUTED = and(
  isNotNull(orders.disputedAt),
  isNull(orders.upheldAt),
  isNull(orders.returnedAt),
);
/** Sin unidades de ninguna opción. */
export const SOLD_OUT = sql<boolean>`not exists (select 1 from ${variants} where ${variants.productId} = ${products.id} and ${variants.stock} > 0)`;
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

/** Lo que cobra LUMEN por venir una línea de un anuncio; el envío va entero a la tienda. */
const adCommission = ({ item, quantity }: Line, ads: Map<string, string>) =>
  ads.has(item.productId) ? percent(item.priceCents * quantity, AD_COMMISSION_PERCENT) : 0;

/**
 * Compras y pedidos. El dinero se mueve solo por la Cartera y siempre con la misma clave para el
 * mismo movimiento, así que repetir un paso no cobra ni devuelve dos veces.
 */
export class ShopOrderService {
  constructor(
    private readonly ctx: TiendaContext,
    private readonly catalog: CatalogService,
    private readonly photos: PhotoService,
  ) {}

  /** `adsOf` dice de qué anuncio viene cada producto: lo sabe Social, no el móvil. */
  async purchase(
    buyerId: string,
    input: PurchaseCreate,
    adsOf: AdsOfProducts,
  ): Promise<ShopOrder[]> {
    const { idempotencyKey } = input;
    const known = await this.purchaseBy(buyerId, idempotencyKey);
    if (known?.voidedAt) throw new LumenError('CONFLICT');
    if (known?.paymentId) return this.ofPurchase(known.id);
    // Un intento a medias que ya puede estar anulando el repaso no se retoma: se cierra.
    if (known && this.isStale(known)) return this.giveUp(known, new LumenError('CONFLICT'));

    let groups: Line[][];
    try {
      groups = byShop(await this.priced(buyerId, input.lines));
      if (this.totalOf(groups) !== input.expectedTotalCents) throw new LumenError('CONFLICT');
      if (known && known.totalCents !== input.expectedTotalCents) throw new LumenError('CONFLICT');
    } catch (error) {
      // Quizá ya se cobró antes de caerse: si ahora no se puede servir, el dinero vuelve ya.
      if (known) return this.giveUp(known, error);
      throw error;
    }
    if (!known) await this.assertNotHoarding(buyerId);
    const totalCents = input.expectedTotalCents;
    const ads = await adsOf(groups.flat().map((line) => line.item.productId));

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
        // LUMEN no cobra comisión del envío: tampoco da cashback por él.
        rewardCents: groups.reduce((sum, lines) => sum + amount(lines), 0),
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
      return this.giveUp(intent, error);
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

  /** Lo que cuesta todo: los productos y un envío por tienda. */
  private totalOf(groups: Line[][]): number {
    return groups.reduce(
      (sum, lines) => sum + amount(lines) + lines[0]!.item.shop.shippingCents,
      0,
    );
  }

  private isStale({ createdAt }: PurchaseRow): boolean {
    return this.ctx.clock.now().getTime() - createdAt.getTime() >= INTENT_MS;
  }

  /** Cierra un intento y falla con su motivo. Si la devolución no sale, la repite el repaso. */
  private async giveUp(purchase: PurchaseRow, reason: unknown): Promise<never> {
    await this.void(purchase).catch(() => undefined);
    throw reason;
  }

  /** Comprar y cancelar una y otra vez deja sin existencias a los demás: se frena por un día. */
  private async assertNotHoarding(buyerId: string): Promise<void> {
    const since = new Date(this.ctx.clock.now().getTime() - DAY_MS);
    const [cancelled] = await this.ctx.db
      .select({ value: countDistinct(orders.purchaseId) })
      .from(orders)
      .where(
        and(
          eq(orders.buyerId, buyerId),
          eq(orders.cancelledBy, 'comprador'),
          gt(orders.cancelledAt, since),
        ),
      );
    if (cancelled!.value >= CANCELLED_PER_DAY) throw new LumenError('RATE_LIMITED');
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
    const sellers = await this.lockShops(
      tx,
      groups.map((lines) => lines[0]!.item.shop.id),
    );
    const createdAt = this.ctx.clock.now();
    for (const lines of groups) {
      const { shop } = lines[0]!.item;
      const id = uuidv7();
      await tx.insert(orders).values({
        id,
        purchaseId,
        buyerId,
        shopId: shop.id,
        sellerId: sellers.get(shop.id)!,
        shopName: shop.name,
        recipient,
        address,
        subtotalCents: amount(lines),
        shippingCents: shop.shippingCents,
        commissionCents: percent(amount(lines), SHOP_COMMISSION_PERCENT),
        adCommissionCents: lines.reduce((sum, line) => sum + adCommission(line, ads), 0),
        createdAt,
        promisedBy: promisedDay(createdAt, shop.dispatchDays),
      });
      await tx.insert(orderItems).values(
        lines.map((line) => ({
          orderId: id,
          variantId: line.variantId,
          productId: line.item.productId,
          name: line.item.productName,
          variantName: line.item.variantName,
          photoId: line.item.photoId,
          quantity: line.quantity,
          unitPriceCents: line.item.priceCents,
          adId: ads.get(line.item.productId) ?? null,
          adCommissionCents: adCommission(line, ads),
        })),
      );
    }
  }

  /**
   * Quien vende en cada tienda: es quien cobrará. Bloqueadas, para que una que se cierra, se retira o
   * se va de vacaciones mientras se paga no se quede con un pedido (R4A-12).
   */
  private async lockShops(tx: TiendaTx, ids: string[]): Promise<Map<string, string>> {
    const rows = await tx
      .select()
      .from(shops)
      .where(inArray(shops.id, ids))
      .orderBy(asc(shops.id))
      .for('share');
    return new Map(
      rows.map(({ id, ownerId, removedAt, paused }) => {
        if (!ownerId || removedAt || paused) throw new LumenError('CONFLICT');
        return [id, ownerId];
      }),
    );
  }

  /** Aparta las unidades, si todo sigue costando lo mismo y queda. */
  private async takeStock(tx: TiendaTx, lines: Line[]): Promise<void> {
    const now = await this.lockProducts(
      tx,
      lines.map((line) => line.item.productId),
    );
    for (const { variantId, quantity, item } of lines) {
      const product = now.get(item.productId);
      if (!product?.active || product.removedAt || product.priceCents !== item.priceCents)
        throw new LumenError('CONFLICT');
      const taken = await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${quantity}` })
        .where(and(eq(variants.id, variantId), gte(variants.stock, quantity)))
        .returning({ id: variants.id });
      if (!taken.length) throw new LumenError('CONFLICT');
      await this.countSold(tx, item.productId, quantity);
    }
  }

  /**
   * Bloquea los productos antes de tocar sus unidades, siempre en el mismo orden. Vender, devolver
   * existencias y editar la ficha pasan todos por aquí, así que nunca se esperan en círculo.
   */
  private async lockProducts(tx: TiendaTx, ids: string[]) {
    const rows = await tx
      .select()
      .from(products)
      .where(inArray(products.id, ids))
      .orderBy(asc(products.id))
      .for('update');
    return new Map(rows.map((row) => [row.id, row]));
  }

  private async countSold(tx: TiendaTx, productId: string, units: number): Promise<void> {
    await tx
      .update(products)
      .set({ sold: sql`greatest(0, ${products.sold} + ${units})`, soldOut: SOLD_OUT })
      .where(eq(products.id, productId));
  }

  /**
   * Anula un pago que no llegó a ser pedido y devuelve lo cobrado, si se cobró. Si otro envío con la
   * misma clave borró el intento al decirle Banco que no, se vuelve a apuntar: lo cobrado no se
   * queda sin dueño (R2A-08).
   */
  private async void(purchase: PurchaseRow): Promise<void> {
    const { id, buyerId, idempotencyKey } = purchase;
    // Sin cerrar hasta comprobar que no se debe nada: el cobro puede llegar después de anularla.
    const open = { voidedAt: this.ctx.clock.now(), settled: false };
    const [voided] = await this.ctx.db
      .insert(purchases)
      .values({ ...purchase, ...open })
      .onConflictDoUpdate({
        target: [purchases.buyerId, purchases.idempotencyKey],
        set: open,
        setWhere: and(eq(purchases.id, id), isNull(purchases.paymentId)),
      })
      .returning();
    if (!voided) return;
    const charge = await this.ctx.wallet.findCharge(buyerId, idempotencyKey);
    if (charge?.amountCents === purchase.totalCents) {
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
        variantId: row.variantId,
        name: row.name,
        variantName: row.variantName,
        photoId: row.photoId,
        quantity: row.quantity,
        unitPriceCents: row.unitPriceCents,
        reviewed: false,
        recalled: false,
      });
    }
    return byOrder;
  }

  /** Los de una misma persona, como los ve ella. */
  private async views(rows: OrderRow[]): Promise<ShopOrder[]> {
    if (!rows.length) return [];
    const now = this.ctx.clock.now();
    const items = await this.itemsOf(rows.map((row) => row.id));
    const bought = [...items.values()].flat().map((item) => item.productId);
    const [removed, written] = await Promise.all([
      this.removedProducts(bought),
      this.ctx.db
        .select({ productId: reviews.productId })
        .from(reviews)
        .where(eq(reviews.authorId, rows[0]!.buyerId)),
    ]);
    const reviewed = new Set(written.map((review) => review.productId));
    const itemsIn = (row: OrderRow) =>
      items.get(row.id)!.map((item) => ({
        ...item,
        reviewed: reviewed.has(item.productId),
        recalled:
          (row.shippedAt ? !row.returnedAt : row.cancelledBy === 'lumen') &&
          removed.has(item.productId),
      }));
    return rows.map((row) => ({
      ...orderView(row, itemsIn(row), now),
      canClaim: canClaim(row, now),
      claimFrom: iso(claimFrom(row, now)),
      reviewUntil: iso(reviewUntil(row, now)),
      returnAddress: statusOf(row, now) === 'devolucion' ? row.returnAddress : '',
      shopId: row.shopId,
      shopName: row.shopName,
      shipBy: shipBy(row).toISOString(),
      returnUntil: iso(returnUntil(row, now)),
      refundedCents: row.refundId ? totalOf(row) : 0,
    }));
  }

  /** De esos productos, los que ha retirado moderación, solos o con su tienda. */
  async removedProducts(ids: string[]): Promise<Set<string>> {
    const rows = await this.ctx.db
      .select({ id: products.id })
      .from(products)
      .innerJoin(shops, eq(shops.id, products.shopId))
      .where(
        and(
          inArray(products.id, ids),
          or(isNotNull(products.removedAt), isNotNull(shops.removedAt)),
        ),
      );
    return new Set(rows.map((row) => row.id));
  }

  private async ofPurchase(purchaseId: string): Promise<ShopOrder[]> {
    return this.views(
      await this.ctx.db.select().from(orders).where(eq(orders.purchaseId, purchaseId)),
    );
  }

  async list(buyerId: string, page = 0): Promise<ShopOrderPage> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(eq(orders.buyerId, buyerId))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(ORDERS_PAGE + 1)
      .offset(page * ORDERS_PAGE);
    return {
      orders: await this.views(rows.slice(0, ORDERS_PAGE)),
      nextPage: rows.length > ORDERS_PAGE ? page + 1 : null,
    };
  }

  /** Todos los de una persona, sin cortar: para su copia de datos. */
  async everyBought(buyerId: string): Promise<ShopOrder[]> {
    return this.views(
      await this.ctx.db
        .select()
        .from(orders)
        .where(eq(orders.buyerId, buyerId))
        .orderBy(desc(orders.createdAt)),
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
    if (first.payoutId === movementId) return { pillar: 'tienda', kind: 'ventas', id: first.id };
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
  async change(id: string, next: Next): Promise<OrderRow> {
    const changed = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
      if (!row) throw new LumenError('NOT_FOUND');
      const patch = await next(row, this.ctx.clock.now(), tx);
      if (!patch) return row;
      // Lo ya ingresado a quien vende no se puede además devolver.
      if (row.payoutId && (patch.cancelledAt || patch.returnedAt)) throw new LumenError('CONFLICT');
      if (patch.cancelledAt || patch.returnedAt) await this.giveBack(tx, row, !!patch.cancelledAt);
      const [after] = await tx.update(orders).set(patch).where(eq(orders.id, id)).returning();
      return after!;
    });
    // El pedido ya está cerrado: si la Cartera falla ahora, la devolución la repite `settle`.
    if (changed.cancelledAt || changed.returnedAt)
      await this.refund(changed).catch(() => undefined);
    return changed;
  }

  /** Deja de contar como venta; lo que no llegó a salir vuelve además a las existencias. */
  private async giveBack(tx: TiendaTx, order: OrderRow, restock: boolean): Promise<void> {
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const productIds = items.map((item) => item.productId);
    await this.lockProducts(tx, productIds);
    for (const { variantId, productId, quantity } of items) {
      if (restock) {
        await tx
          .update(variants)
          .set({ stock: sql`least(${PRODUCT_STOCK_MAX}, ${variants.stock} + ${quantity})` })
          .where(eq(variants.id, variantId));
      }
      await this.countSold(tx, productId, -quantity);
    }
    // Lo que se devuelve ya no cuenta en la nota: si no, inflarla saldría gratis.
    if (!restock) {
      const kept = await this.keptProducts(tx, order, productIds);
      const gone = productIds.filter((id) => !kept.has(id));
      await tx
        .update(reviews)
        .set({ returned: true })
        .where(and(eq(reviews.authorId, order.buyerId), inArray(reviews.productId, gone)));
    }
  }

  /** De esos productos, los que quien compró se quedó en otro pedido: su opinión sigue contando. */
  private async keptProducts(tx: TiendaTx, order: OrderRow, productIds: string[]) {
    const rows = await tx
      .select({ order: orders, productId: orderItems.productId })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.buyerId, order.buyerId),
          ne(orders.id, order.id),
          isNull(orders.returnedAt),
          inArray(orderItems.productId, productIds),
        ),
      );
    const now = this.ctx.clock.now();
    return new Set(rows.filter((row) => deliveryOf(row.order, now)).map((row) => row.productId));
  }

  /** El cobro con el que se pagó un pedido. */
  private async paymentOf({ purchaseId }: OrderRow): Promise<string> {
    const [purchase] = await this.ctx.db
      .select({ paymentId: purchases.paymentId })
      .from(purchases)
      .where(eq(purchases.id, purchaseId));
    return purchase!.paymentId!;
  }

  /** Devuelve el pedido entero. Si la Cartera falla, lo reintenta el repaso de cada hora. */
  private async refund(row: OrderRow): Promise<void> {
    if (row.refundId) return;
    const paid = await this.ctx.wallet.refund(row.buyerId, {
      movementId: await this.paymentOf(row),
      amountCents: totalOf(row),
      idempotencyKey: row.id,
      rewardCents: row.subtotalCents,
    });
    const settledAt = this.ctx.clock.now();
    await this.ctx.db
      .update(orders)
      .set({ refundId: paid.id, settledAt })
      .where(eq(orders.id, row.id));
  }

  private async byBuyer(buyerId: string, id: string, next: Next): Promise<ShopOrder> {
    await this.change(id, (row, now, tx) => {
      if (row.buyerId !== buyerId) throw new LumenError('NOT_FOUND');
      return next(row, now, tx);
    });
    return this.get(buyerId, id);
  }

  cancel(buyerId: string, id: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      if (row.cancelledBy === 'comprador') return null;
      if (statusOf(row, now) !== 'preparando') throw new LumenError('CONFLICT');
      return { cancelledAt: now, cancelledBy: 'comprador' };
    });
  }

  /** Ha llegado; si se había reclamado, la reclamación se retira sola. */
  receive(buyerId: string, id: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      const status = statusOf(row, now);
      if (status === 'entregado' && row.deliveredAt) return null;
      if (status !== 'enviado' && status !== 'incidencia') throw new LumenError('CONFLICT');
      return {
        deliveredAt: now,
        claimedAt: null,
        claimText: '',
        claimPhotoIds: [],
        disputedAt: null,
        disputeText: '',
      };
    });
  }

  /** «No me ha llegado»: la tienda contesta o, si no dice nada a tiempo, se devuelve el dinero. */
  async claim(buyerId: string, id: string, said: ReturnRequest): Promise<ShopOrder> {
    await this.photos.assertOwn(buyerId, said.photoIds);
    return this.byBuyer(buyerId, id, (row, now) => {
      if (statusOf(row, now) === 'incidencia') return null;
      if (!canClaim(row, now)) throw new LumenError('CONFLICT');
      return { claimedAt: now, claimText: said.text, claimPhotoIds: said.photoIds };
    });
  }

  /** Desistimiento: 14 días desde la entrega, sin tener que dar motivos (CUM-09). */
  async askReturn(buyerId: string, id: string, said: ReturnRequest): Promise<ShopOrder> {
    await this.photos.assertOwn(buyerId, said.photoIds);
    return this.byBuyer(buyerId, id, async (row, now, tx) => {
      if (statusOf(row, now) === 'devolucion') return null;
      if (!returnUntil(row, now)) throw new LumenError('CONFLICT');
      // Con la tienda bloqueada: la dirección que se ponga a la vez llega también a esta devolución.
      const [shop] = await tx
        .select({ returnAddress: shops.returnAddress })
        .from(shops)
        .where(eq(shops.id, row.shopId))
        .for('share');
      const returnAddress = shop?.returnAddress ?? '';
      return {
        returnAddress,
        returnable: !!returnAddress,
        returnAskedAt: now,
        returnText: said.text,
        claimPhotoIds: said.photoIds,
        // Lo que se discutió y se decidió antes era si había llegado: esto se explica de nuevo.
        disputeText: '',
        decisionText: '',
        reviewedAt: null,
        // Dado por entregado: al devolverlo confirma que lo tiene.
        deliveredAt: deliveryOf(row, now),
      };
    });
  }

  /**
   * La dirección de la tienda pasa a las devoluciones que aún no se han mandado. Las que la
   * esperaban empiezan a contar ahora: sin ella no había a dónde enviarlo (R2A-06).
   */
  async setReturnAddress(shopId: string, returnAddress: string): Promise<void> {
    const now = this.ctx.clock.now();
    const waiting = and(
      eq(orders.shopId, shopId),
      isNotNull(orders.returnAskedAt),
      isNull(orders.returnSentAt),
      isNull(orders.returnedAt),
      isNull(orders.settledAt),
      ne(orders.returnAddress, returnAddress),
    );
    const rows = await this.ctx.db.select().from(orders).where(waiting);
    // La que ya caducó no se abre por cambiar la dirección.
    const open = rows.filter((row) => !returnLapsedAt(row, now)).map((row) => row.id);
    await this.ctx.db
      .update(orders)
      .set({
        returnAddress,
        returnAddressAt: now,
        returnable: true,
        returnAskedAt: sql`case when ${orders.returnAddress} = '' then ${now.toISOString()}::timestamptz else ${orders.returnAskedAt} end`,
      })
      .where(and(waiting, inArray(orders.id, open)));
  }

  /** Lo ha mandado de vuelta: desde aquí corre el plazo de la tienda para confirmarlo. */
  sendReturn(buyerId: string, id: string, returnTracking: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      if (statusOf(row, now) !== 'devolucion') throw new LumenError('CONFLICT');
      if (row.disputedAt || !row.returnAddress) throw new LumenError('CONFLICT');
      return { returnSentAt: row.returnSentAt ?? now, returnTracking };
    });
  }

  /** Se lo queda: solo si aún no lo había mandado. */
  keep(buyerId: string, id: string): Promise<ShopOrder> {
    return this.byBuyer(buyerId, id, (row, now) => {
      const status = statusOf(row, now);
      if (status === 'entregado') return null;
      if (status !== 'devolucion' || row.returnSentAt) throw new LumenError('CONFLICT');
      return {
        returnAskedAt: null,
        returnText: '',
        returnAddress: '',
        returnAddressAt: null,
        returnable: false,
      };
    });
  }

  /** Lo vendido por cada anuncio, sin lo cancelado ni lo devuelto. */
  async salesOfAds(adIds: string[]) {
    const rows = adIds.length
      ? await this.ctx.db
          .select({
            adId: orderItems.adId,
            sales: sql<number>`sum(${orderItems.quantity})::int`,
            salesCents: sql<number>`sum(${orderItems.quantity} * ${orderItems.unitPriceCents})::int`,
            commissionCents: sql<number>`sum(${orderItems.adCommissionCents})::int`,
          })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .where(
            and(
              inArray(orderItems.adId, adIds),
              isNull(orders.cancelledAt),
              isNull(orders.returnedAt),
            ),
          )
          .groupBy(orderItems.adId)
      : [];
    return new Map(rows.map(({ adId, ...totals }) => [adId!, totals]));
  }

  /* ---------- Desacuerdos ---------- */

  /** Los pedidos en los que las partes no se ponen de acuerdo, para el equipo de soporte. */
  disputes(id?: string): Promise<StaffRow[]> {
    return this.forStaff(and(DISPUTED, id ? eq(orders.id, id) : undefined), asc(orders.disputedAt));
  }

  /** Los decididos a favor de la tienda que aún no se le han ingresado: se pueden corregir. */
  async decided(id?: string): Promise<StaffRow[]> {
    const rows = await this.forStaff(
      and(
        isNotNull(orders.decidedAt),
        isNull(orders.returnedAt),
        isNull(orders.payoutId),
        id ? eq(orders.id, id) : undefined,
      ),
      desc(orders.decidedAt),
    );
    return rows.filter((row) => row.canReopen);
  }

  byId(id: string): Promise<StaffRow[]> {
    return this.forStaff(eq(orders.id, id), desc(orders.createdAt));
  }

  /** Cuántos esperan al equipo, y desde cuándo el que más. */
  async disputeStats(): Promise<{ pending: number; oldest: Date | null }> {
    const [row] = await this.ctx.db
      .select({ pending: count(), oldest: min(orders.disputedAt) })
      .from(orders)
      .where(DISPUTED);
    return row!;
  }

  /** Los pedidos con ese número, que es el final de su identificador. */
  numbered(number: string): Promise<StaffRow[]> {
    return this.forStaff(eq(sql`right(${orders.id}::text, 8)`, number), desc(orders.createdAt));
  }

  private async forStaff(which: SQL | undefined, order: SQL): Promise<StaffRow[]> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(which)
      .orderBy(order)
      .limit(STAFF_SHOWN);
    const [items, ofBuyer, ofShop] = await Promise.all([
      this.itemsOf(rows.map((row) => row.id)),
      this.history(
        'buyerId',
        rows.map((row) => row.buyerId),
      ),
      this.history(
        'shopId',
        rows.map((row) => row.shopId),
      ),
    ]);
    const now = this.ctx.clock.now();
    return rows.map((row) => {
      // Al decidir que sí llegó, la reclamación se cierra pero queda lo que se dijo.
      const claimed = row.claimedAt || (isDecided(row) && !row.returnAskedAt);
      const kind = claimed ? 'incidencia' : row.returnAskedAt ? 'devolucion' : null;
      return {
        buyerId: row.buyerId,
        sellerId: row.sellerId,
        orderId: row.id,
        status: statusOf(row, now),
        shopName: row.shopName,
        items: items.get(row.id)!.map(({ name, quantity }) => ({ name, quantity })),
        totalCents: totalOf(row),
        kind,
        buyerText: kind === 'incidencia' ? row.claimText : row.returnText,
        buyerPhotoIds: row.claimPhotoIds,
        shopText: row.disputeText,
        tracking: row.tracking,
        returnTracking: row.returnTracking,
        customerHistory: ofBuyer(row.buyerId),
        shopHistory: ofShop(row.shopId),
        createdAt: row.createdAt.toISOString(),
        shippedAt: iso(row.shippedAt),
        deliveredAt: iso(deliveryOf(row, now)),
        deliveryAssumed: !row.deliveredAt && !!deliveryOf(row, now),
        claimedAt: iso(row.claimedAt),
        returnAskedAt: iso(row.returnAskedAt),
        returnSentAt: iso(row.returnSentAt),
        disputedAt: iso(row.disputedAt),
        decidedAt: iso(row.decidedAt),
        decisionText: row.decisionText,
        canReview: canReview(row, now),
        canReopen: canReopen(row, now),
      };
    });
  }

  /**
   * Cuántos pedidos llevan últimamente y en cuántos se reclamó algo. Devolver sin más es un derecho:
   * no cuenta en contra de nadie (CUM-09).
   */
  private async history(by: 'buyerId' | 'shopId', ids: string[]) {
    const since = new Date(this.ctx.clock.now().getTime() - CLAIM_HISTORY_DAYS * DAY_MS);
    const problem = or(
      isNotNull(orders.claimedAt),
      isNotNull(orders.disputedAt),
      isNotNull(orders.decidedAt),
    );
    const rows = await this.ctx.db
      .select({
        id: orders[by],
        orders: count(),
        claims: sql<number>`(count(*) filter (where ${problem}))::int`,
      })
      .from(orders)
      .where(and(inArray(orders[by], ids), gt(orders.createdAt, since)))
      .groupBy(orders[by]);
    return historyById(rows);
  }

  /**
   * El equipo decide: devolver todo el dinero o dar la razón a la tienda. Si se discutía que
   * hubiera llegado, cuenta como entregado desde ahora, con sus días para devolverlo (CUM-09).
   */
  async decide(id: string, { refund, answer }: StaffShopAnswer): Promise<void> {
    await this.change(id, (latest, now) => {
      const waits = ['incidencia', 'devolucion'].includes(statusOf(latest, now));
      if (!latest.disputedAt || !waits) throw new LumenError('NOT_FOUND');
      const decided = { decidedAt: now, decisionText: answer };
      if (refund) return { ...decided, returnedAt: now, returnedBy: 'lumen' };
      if (!latest.claimedAt) return { ...decided, upheldAt: now };
      return { ...decided, deliveredAt: now, claimedAt: null, disputedAt: null };
    });
  }

  /** Dar la razón a la tienda por error se corrige mientras no se le haya ingresado. */
  async reopen(id: string): Promise<void> {
    await this.change(id, (row, now) => {
      if (!canReopen(row, now)) throw new LumenError('NOT_FOUND');
      const open = { decidedAt: null, decisionText: '', disputedAt: now, reviewedAt: now };
      if (row.upheldAt) return { ...open, upheldAt: null };
      // Se discutía que hubiera llegado.
      return { ...open, claimedAt: now, deliveredAt: null };
    });
  }

  /**
   * La devolución caducó porque quien compró no dijo que la había mandado. Si lo demuestra a tiempo,
   * cuenta como enviada y lo decide el equipo (R4A-02).
   */
  async review(id: string): Promise<void> {
    await this.change(id, (row, now) => {
      if (!canReview(row, now)) throw new LumenError('NOT_FOUND');
      return { returnSentAt: now, disputedAt: now, reviewedAt: now };
    });
  }

  /** Moderación ha retirado algo o ha cerrado una cuenta: lo vendido que aún no ha salido no se envía, y el dinero vuelve. */
  async cancelUnsent(of: SoldOf): Promise<void> {
    await eachOrFail(await this.unsentOf(of), ({ id }) =>
      this.change(id, (row, now) =>
        statusOf(row, now) === 'preparando' ? { cancelledAt: now, cancelledBy: 'lumen' } : null,
      ).then(() => undefined),
    );
  }

  /** Cuántos pedidos se cancelarían al retirarlo, y cuánto se devolvería. */
  async unsent(of: SoldOf): Promise<{ orders: number; cents: number }> {
    const rows = await this.unsentOf(of);
    return { orders: rows.length, cents: rows.reduce((sum, row) => sum + totalOf(row), 0) };
  }

  private unsentOf(of: SoldOf): Promise<OrderRow[]> {
    const which =
      'shopId' in of
        ? eq(orders.shopId, of.shopId)
        : 'accountId' in of
          ? or(eq(orders.buyerId, of.accountId), eq(orders.sellerId, of.accountId))
          : inArray(
              orders.id,
              this.ctx.db
                .select({ id: orderItems.orderId })
                .from(orderItems)
                .where(eq(orderItems.productId, of.productId)),
            );
    return this.ctx.db
      .select()
      .from(orders)
      .where(and(which, isNull(orders.shippedAt), isNull(orders.cancelledAt)))
      .execute();
  }

  /* ---------- Cada hora ---------- */

  /**
   * Devuelve los cobros que se quedaron sin pedido, cierra lo que ha vencido, devuelve lo pendiente e
   * ingresa a cada tienda lo que ya no se puede devolver. Un pedido que falla no frena a los demás.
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
    // Antes de vencer el plazo para enviar no hay nada que hacer con un pedido, salvo devolverlo.
    const due = new Date(now.getTime() - SHIP_LIMIT_DAYS * DAY_MS);
    const open = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          isNull(orders.refundId),
          isNull(orders.payoutId),
          or(
            lt(orders.createdAt, due),
            isNotNull(orders.cancelledAt),
            isNotNull(orders.returnedAt),
          ),
        ),
      );
    await eachOrFail(
      [
        ...stale.map((purchase) => () => this.void(purchase)),
        ...open.map((row) => () => this.settleOrder(row, now)),
        () => this.forgetDelivery(now),
      ],
      (work) => work(),
    );
  }

  private async settleOrder(row: OrderRow, now: Date): Promise<void> {
    if (row.cancelledAt || row.returnedAt) return this.refund(row);
    const late = overdue(row, now);
    if (late) {
      const review = late === 'devolver' && (await this.needsReview(row, now));
      await this.change(row.id, (latest) => {
        const what = overdue(latest, now);
        if (what === 'cancelar') return { cancelledAt: now, cancelledBy: 'plazo' };
        // Otro lo ha cerrado mientras tanto: ya no hay nada que hacer.
        if (what !== 'devolver') return null;
        return review ? { disputedAt: now } : { returnedAt: now, returnedBy: 'plazo' };
      });
      return;
    }
    // También con una medida: es dinero ya ganado, que se queda en su cuenta (MED-06, EST3-03).
    if (!payable(row, now)) return;
    // Salvo si se cerró por estafa: hasta que soporte lo apruebe, no se ingresa.
    if ((await this.ctx.people.fundsHeld([row.sellerId])).size) return;
    const paymentId = await this.paymentOf(row);
    // Con la fila bloqueada: mientras se ingresa no se puede devolver.
    await this.ctx.db.transaction(async (tx) => {
      const [latest] = await tx.select().from(orders).where(eq(orders.id, row.id)).for('update');
      if (!latest || latest.payoutId || !payable(latest, now)) return;
      const paid = await this.ctx.wallet.payout(
        latest.sellerId,
        {
          amountCents: netOf(latest),
          feeCents: latest.commissionCents + latest.adCommissionCents,
          merchant: 'LUMEN Tienda',
          idempotencyKey: latest.id,
          paymentId,
        },
        tx,
      );
      if (!paid) return;
      await tx
        .update(orders)
        .set({ payoutId: paid.id, settledAt: now })
        .where(eq(orders.id, latest.id));
    });
  }

  /**
   * El silencio de la tienda ya le ha devuelto el dinero varias veces: esta la mira el equipo, tenga
   * o no un seguimiento que nadie comprueba. No si es la tienda quien no dice a dónde devolverlo.
   */
  private async needsReview(row: OrderRow, now: Date): Promise<boolean> {
    if (row.returnAskedAt && !row.returnSentAt) return false;
    const [silent] = await this.ctx.db
      .select({ value: count() })
      .from(orders)
      .where(
        and(
          eq(orders.buyerId, row.buyerId),
          eq(orders.returnedBy, 'plazo'),
          gt(orders.returnedAt, new Date(now.getTime() - SILENT_REFUND_DAYS * DAY_MS)),
        ),
      );
    return silent!.value >= SILENT_REFUNDS_MAX;
  }

  /** Lo cobrado que aún no se ha devuelto ni ingresado: tiene que estar en la cuenta `comercios`. */
  async heldCents(): Promise<number> {
    const open = await this.ctx.db
      .select()
      .from(orders)
      .where(and(isNull(orders.refundId), isNull(orders.payoutId)));
    return open.reduce((sum, row) => sum + totalOf(row), 0);
  }

  /** La dirección y lo escrito dejan de hacer falta un tiempo después de cerrarse el pedido. */
  private async forgetDelivery(now: Date): Promise<void> {
    const before = new Date(now.getTime() - DELIVERY_DATA_DAYS * DAY_MS);
    await this.ctx.db
      .update(orders)
      .set(NO_DELIVERY_DATA)
      .where(and(lt(orders.settledAt, before), HAS_DELIVERY_DATA));
  }

  /**
   * Antes de una baja: con dinero por devolverle o por ingresarle no se cierra la cuenta, porque se
   * quedaría sin dueño (EST-45). Lo ya enviado a quien compra no la impide: solo pierde la devolución.
   */
  async assertSettled(accountId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const attempts = await this.ctx.db
      .select()
      .from(purchases)
      .where(
        and(
          eq(purchases.buyerId, accountId),
          isNull(purchases.paymentId),
          eq(purchases.settled, false),
        ),
      );
    // Un cobro sin pedido: se devuelve antes de irse; si no se puede, la baja espera.
    for (const attempt of attempts) {
      await this.void(attempt).catch(() => {
        throw new LumenError('ORDERS_OPEN');
      });
    }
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
      return refunding || ['preparando', 'incidencia', 'devolucion'].includes(status);
    });
    if (owed) throw new LumenError('ORDERS_OPEN');
  }

  /** Baja: lo que no ha salido se cancela y los pedidos cerrados pierden los datos de entrega. */
  async purge(accountId: string): Promise<void> {
    const now = this.ctx.clock.now();
    const own = await this.ctx.db.select().from(orders).where(eq(orders.buyerId, accountId));
    const sold = await this.ctx.db.select().from(orders).where(eq(orders.sellerId, accountId));
    for (const row of [...own, ...sold]) {
      if (statusOf(row, now) !== 'preparando') continue;
      const cancelledBy = row.buyerId === accountId ? 'comprador' : 'tienda';
      await this.change(row.id, () => ({ cancelledAt: now, cancelledBy }));
    }
    await this.ctx.db.update(orders).set(NO_DELIVERY_DATA).where(eq(orders.buyerId, accountId));
    // Lo que puso quien vendía: su dirección, que suele ser su casa, y lo que escribió.
    await this.ctx.db
      .update(orders)
      .set({ returnAddress: '', disputeText: '' })
      .where(eq(orders.sellerId, accountId));
  }
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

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
  shippedAt: iso(row.shippedAt),
  deliveredAt: iso(deliveryOf(row, now)),
  cancelledBy: row.cancelledBy,
  returnedBy: row.returnedBy,
  claimText: row.claimText,
  returnText: row.returnText,
  claimPhotoIds: row.claimPhotoIds,
  returnSentAt: iso(row.returnSentAt),
  returnTracking: row.returnTracking,
  disputeText: row.disputeText,
  upheld: !!row.upheldAt,
  decided: isDecided(row),
  returnLapsed: !!returnLapsedAt(row, now),
  decisionText: row.decisionText,
  promisedBy: iso(row.promisedBy),
  deadline: iso(deadlineOf(row, now)),
});

import {
  LumenError,
  ORDERS_PAGE,
  PRODUCT_STOCK_MAX,
  SHOP_PRODUCTS_MAX,
  type OwnProduct,
  type ProductInput,
  type SellerNeed,
  type SellerOrder,
  type SellerOrderPage,
  type SellerPanel,
  type Shop,
  type ShopInput,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import { shopView, type CatalogService } from './catalog';
import type { TiendaContext, TiendaTx } from './context';
import { orderView, SOLD_OUT, type ShopOrderService } from './orders';
import type { PhotoService } from './photos';
import { orders, products, shops, variants } from './schema';
import { plain } from './search';
import { netOf, payAt, shipBy, statusOf, waitsForShop, type OrderRow } from './status';

type ProductRow = typeof products.$inferSelect;

/** Mientras hay que enviar algo o recogerlo, la tienda necesita saber a dónde; después, no. */
const NEEDS_ADDRESS = new Set(['preparando', 'enviado', 'incidencia', 'devolucion']);
const NET = sql`${orders.subtotalCents} + ${orders.shippingCents} - ${orders.commissionCents} - ${orders.adCommissionCents}`;
const sumOf = (condition: ReturnType<typeof and>) =>
  sql<number>`coalesce(sum(${NET}) filter (where ${condition}), 0)::int`;

/** Pasa a ser otra cosa: otra categoría, u otro nombre sin conservar ninguna foto. */
const isAnother = (before: ProductRow, input: ProductInput) =>
  before.category !== input.category ||
  (before.name !== input.name && !input.photoIds.some((id) => before.photoIds.includes(id)));

/** Lo que hace quien vende: su tienda, sus productos y los pedidos que le llegan. */
export class SellerService {
  constructor(
    private readonly ctx: TiendaContext,
    private readonly catalog: CatalogService,
    private readonly orderService: ShopOrderService,
    private readonly photos: PhotoService,
  ) {}

  private async shopOf(ownerId: string) {
    const [row] = await this.ctx.db.select().from(shops).where(eq(shops.ownerId, ownerId));
    return row;
  }

  async shop(ownerId: string): Promise<Shop | null> {
    const row = await this.shopOf(ownerId);
    return row ? shopView(row, ownerId) : null;
  }

  private async requireShop(ownerId: string) {
    const row = await this.shopOf(ownerId);
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Qué le falta para vender: la identidad verificada (NUC-06) y una cuenta donde cobrar. */
  private async needs(ownerId: string): Promise<SellerNeed | null> {
    const [allowed, collects] = await Promise.all([
      this.ctx.people.sellers([ownerId]),
      this.ctx.people.canCollect(ownerId),
    ]);
    if (!allowed.has(ownerId)) return 'identidad';
    return collects ? null : 'cuenta';
  }

  private async requireSeller(ownerId: string): Promise<void> {
    const needs = await this.needs(ownerId);
    if (needs) throw new LumenError(needs === 'identidad' ? 'FORBIDDEN' : 'ACCOUNT_NOT_FOUND');
  }

  /** Abre la tienda o cambia sus datos. */
  async saveShop(ownerId: string, input: ShopInput): Promise<Shop> {
    await this.requireSeller(ownerId);
    const change = { ...input, search: plain(input.name) };
    const [row] = await this.ctx.db
      .insert(shops)
      .values({ id: uuidv7(), ownerId, ...change, createdAt: this.ctx.clock.now() })
      .onConflictDoUpdate({ target: shops.ownerId, set: change })
      .returning();
    return shopView(row!, ownerId);
  }

  async panel(ownerId: string): Promise<SellerPanel> {
    const [shop, needs] = await Promise.all([this.shopOf(ownerId), this.needs(ownerId)]);
    if (!shop) {
      return {
        shop: null,
        returnAddress: '',
        needs,
        pending: 0,
        toCollectCents: 0,
        collectedCents: 0,
        orders: [],
        products: [],
      };
    }
    const now = this.ctx.clock.now();
    const own = eq(orders.shopId, shop.id);
    const open = and(own, isNull(orders.refundId), isNull(orders.payoutId));
    const [[totals], unfinished, latest, onSale] = await Promise.all([
      this.ctx.db
        .select({
          toCollect: sumOf(
            and(isNull(orders.payoutId), isNull(orders.cancelledAt), isNull(orders.returnedAt)),
          ),
          collected: sumOf(isNotNull(orders.payoutId)),
        })
        .from(orders)
        .where(own),
      this.ctx.db
        .select()
        .from(orders)
        .where(
          and(
            open,
            or(
              isNull(orders.shippedAt),
              isNotNull(orders.claimedAt),
              isNotNull(orders.returnSentAt),
            ),
          ),
        )
        .orderBy(desc(orders.createdAt), desc(orders.id)),
      this.page(shop.id, 0),
      this.products(shop.id),
    ]);
    // Lo que espera algo de la tienda va siempre y lo primero, por antiguo que sea.
    const waiting = unfinished.filter((row) => waitsForShop(row, now));
    const listed = new Set(waiting.map((row) => row.id));
    const shown = [...waiting, ...latest.rows.filter((row) => !listed.has(row.id))];
    return {
      shop: shopView(shop, ownerId),
      returnAddress: shop.returnAddress,
      needs,
      pending: waiting.length,
      toCollectCents: totals!.toCollect,
      collectedCents: totals!.collected,
      orders: await this.orderViews(shown, now),
      products: onSale,
    };
  }

  private async page(shopId: string, page: number) {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(eq(orders.shopId, shopId))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(ORDERS_PAGE + 1)
      .offset(page * ORDERS_PAGE);
    return {
      rows: rows.slice(0, ORDERS_PAGE),
      nextPage: rows.length > ORDERS_PAGE ? page + 1 : null,
    };
  }

  /** Todas las ventas, de la más nueva a la más antigua. */
  async sales(ownerId: string, page: number): Promise<SellerOrderPage> {
    const shop = await this.requireShop(ownerId);
    const { rows, nextPage } = await this.page(shop.id, page);
    return { orders: await this.orderViews(rows, this.ctx.clock.now()), nextPage };
  }

  /** Todas las ventas sin cortar y sin los datos de quien compró: para la copia de datos. */
  async everySold(ownerId: string) {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(eq(orders.sellerId, ownerId))
      .orderBy(desc(orders.createdAt));
    const views = await this.orderViews(rows, this.ctx.clock.now());
    return views.map(
      ({ recipient: _name, address: _address, claimText: _claim, returnText: _text, ...sale }) =>
        sale,
    );
  }

  private async orderViews(rows: OrderRow[], now: Date): Promise<SellerOrder[]> {
    const items = await this.orderService.itemsOf(rows.map((row) => row.id));
    return rows.map((row) => {
      const view = orderView(row, items.get(row.id)!, now);
      const visible = NEEDS_ADDRESS.has(view.status);
      return {
        ...view,
        recipient: visible ? view.recipient : '',
        address: visible ? view.address : '',
        netCents: netOf(row),
        adCommissionCents: row.adCommissionCents,
        shipBy: shipBy(row).toISOString(),
        payAt: payAt(row, now)?.toISOString() ?? null,
        paid: !!row.payoutId,
      };
    });
  }

  private async products(shopId: string): Promise<OwnProduct[]> {
    const rows = await this.ctx.db
      .select()
      .from(products)
      .where(eq(products.shopId, shopId))
      .orderBy(desc(products.createdAt), desc(products.id));
    if (!rows.length) return [];
    const options = await this.catalog.variantsOf(rows.map((row) => row.id));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category,
      priceCents: row.priceCents,
      photoIds: row.photoIds,
      variants: options
        .filter((option) => option.productId === row.id)
        .map(({ id, name, stock }) => ({ id, name, stock })),
      sold: row.sold,
      active: row.active,
      removed: !!row.removedAt,
    }));
  }

  /**
   * Guarda un producto con el identificador que trae: lo crea o, si ya es suyo, lo cambia; así
   * repetir un envío que se cortó no lo duplica. Los pedidos hechos no cambian. Dice si ha pasado a
   * ser otro producto: empieza sin opiniones y sus anuncios se paran.
   */
  async saveProduct(ownerId: string, id: string, input: ProductInput): Promise<{ other: boolean }> {
    const shop = await this.requireShop(ownerId);
    await this.requireSeller(ownerId);
    await this.photos.requireOwn(ownerId, input.photoIds, id);
    const { variants: options, ...fields } = input;
    const change = { ...fields, search: plain(`${fields.name} ${fields.description}`) };
    return this.ctx.db.transaction(async (tx) => {
      const [before] = await tx.select().from(products).where(eq(products.id, id)).for('update');
      if (before && before.shopId !== shop.id) throw new LumenError('NOT_FOUND');
      const other = !!before && isAnother(before, input);
      if (before) {
        const reset = other ? { reviewedSince: this.ctx.clock.now() } : {};
        await tx
          .update(products)
          .set({ ...change, ...reset })
          .where(eq(products.id, id));
      } else {
        await this.assertRoom(tx, shop.id);
        await tx
          .insert(products)
          .values({ id, shopId: shop.id, ...change, createdAt: this.ctx.clock.now() });
      }
      await this.saveVariants(tx, id, options);
      await tx.update(products).set({ soldOut: SOLD_OUT }).where(eq(products.id, id));
      return { other };
    });
  }

  /** Con la tienda bloqueada, para que dos altas a la vez no pasen del máximo. */
  private async assertRoom(tx: TiendaTx, shopId: string): Promise<void> {
    await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for('update');
    const [total] = await tx
      .select({ value: count() })
      .from(products)
      .where(eq(products.shopId, shopId));
    if (total!.value >= SHOP_PRODUCTS_MAX) throw new LumenError('CONFLICT');
  }

  private async saveVariants(
    tx: TiendaTx,
    productId: string,
    options: ProductInput['variants'],
  ): Promise<void> {
    const before = await tx.select().from(variants).where(eq(variants.productId, productId));
    const stocked = new Map(before.map((row) => [row.id, row.stock]));
    const kept = options.flatMap((option) => (option.id ? [option.id] : []));
    if (kept.some((id) => !stocked.has(id))) throw new LumenError('VALIDATION_FAILED');
    await tx
      .delete(variants)
      .where(
        and(
          eq(variants.productId, productId),
          kept.length ? notInArray(variants.id, kept) : undefined,
        ),
      );
    for (const [position, { id = uuidv7(), name, stock: wanted, seenStock }] of options.entries()) {
      // Lo que se vendió mientras se editaba sigue vendido: se suma o se quita la diferencia.
      const sold = seenStock === undefined ? 0 : seenStock - (stocked.get(id) ?? seenStock);
      const stock = Math.min(PRODUCT_STOCK_MAX, Math.max(0, wanted - sold));
      await tx
        .insert(variants)
        .values({ id, productId, name, stock, position })
        .onConflictDoUpdate({ target: variants.id, set: { name, stock, position } });
    }
  }

  async setActive(ownerId: string, productId: string, active: boolean): Promise<void> {
    const shop = await this.requireShop(ownerId);
    // Parar de vender se puede siempre; volver a hacerlo, solo quien puede vender.
    if (active) await this.requireSeller(ownerId);
    const changed = await this.ctx.db
      .update(products)
      .set({ active })
      .where(and(eq(products.id, productId), eq(products.shopId, shop.id)))
      .returning({ id: products.id });
    if (!changed.length) throw new LumenError('NOT_FOUND');
  }

  /** Cambia un pedido de la propia tienda; nulo si ya estaba hecho. */
  private async move(
    ownerId: string,
    orderId: string,
    next: (row: OrderRow, now: Date) => Partial<OrderRow> | null,
  ): Promise<void> {
    await this.orderService.change(orderId, (row, now) => {
      if (row.sellerId !== ownerId) throw new LumenError('NOT_FOUND');
      return next(row, now);
    });
  }

  /** Lo ha enviado. Mientras va de camino se puede corregir el seguimiento. */
  ship(ownerId: string, orderId: string, tracking: string): Promise<void> {
    return this.move(ownerId, orderId, (row, now) => {
      const status = statusOf(row, now);
      if (status === 'enviado' || status === 'incidencia') return { tracking };
      if (status !== 'preparando') throw new LumenError('CONFLICT');
      return { shippedAt: now, tracking };
    });
  }

  /** No puede servirlo: se cancela y quien compró recupera su dinero. */
  reject(ownerId: string, orderId: string): Promise<void> {
    return this.move(ownerId, orderId, (row, now) => {
      if (row.cancelledBy === 'tienda') return null;
      if (statusOf(row, now) !== 'preparando') throw new LumenError('CONFLICT');
      return { cancelledAt: now, cancelledBy: 'tienda' };
    });
  }

  /** Ha recibido lo devuelto, o da la razón a quien dice que no le llegó: se devuelve el dinero. */
  refund(ownerId: string, orderId: string): Promise<void> {
    return this.move(ownerId, orderId, (row, now) => {
      const status = statusOf(row, now);
      if (status === 'devuelto') return null;
      if (status !== 'incidencia' && status !== 'devolucion') throw new LumenError('CONFLICT');
      return { returnedAt: now };
    });
  }

  /** No está de acuerdo: se para todo hasta que decida el equipo de LUMEN. */
  dispute(ownerId: string, orderId: string, disputeText: string): Promise<void> {
    return this.move(ownerId, orderId, (row, now) => {
      if (row.disputedAt) return null;
      const status = statusOf(row, now);
      const arrived = status === 'devolucion' && row.returnSentAt;
      if (status !== 'incidencia' && !arrived) throw new LumenError('CONFLICT');
      return { disputedAt: now, disputeText };
    });
  }

  /** Baja: la tienda se queda sin dueño y sin nada a la venta. */
  async purge(ownerId: string): Promise<void> {
    const shop = await this.shopOf(ownerId);
    if (!shop) return;
    await this.ctx.db
      .update(products)
      .set({ active: false, photoIds: [] })
      .where(eq(products.shopId, shop.id));
    await this.ctx.db
      .update(shops)
      .set({ ownerId: null, name: '', search: '', description: '', returnAddress: '' })
      .where(eq(shops.id, shop.id));
  }
}

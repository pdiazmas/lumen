import {
  LumenError,
  ORDERS_PAGE,
  PANEL_WAITING,
  PRODUCT_STOCK_MAX,
  SHOP_PRODUCTS_MAX,
  type OwnProduct,
  type ProductInput,
  type SalesQuery,
  type SellerNeed,
  type SellerOrder,
  type SellerOrderPage,
  type SellerPanel,
  type Shop,
  type ShopInput,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { shopView, type CatalogService } from './catalog';
import type { TiendaContext, TiendaTx } from './context';
import { orderView, SOLD_OUT, type ShopOrderService } from './orders';
import type { PhotoService } from './photos';
import { orderItems, orders, products, shops, variants } from './schema';
import { deadlineOf, netOf, payAt, shipBy, statusOf, waitsForShop, type OrderRow } from './status';

type ProductRow = typeof products.$inferSelect;

/** Mientras hay que enviar algo o recogerlo, la tienda necesita saber a dónde; después, no. */
const NEEDS_ADDRESS = new Set(['preparando', 'enviado', 'incidencia', 'devolucion']);
const NET = sql`${orders.subtotalCents} + ${orders.shippingCents} - ${orders.commissionCents} - ${orders.adCommissionCents}`;
const sumOf = (condition: ReturnType<typeof and>) =>
  sql<number>`coalesce(sum(${NET}) filter (where ${condition}), 0)::int`;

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

  /** Antes de pedirle los datos de cobro: solo a quien ya puede vender por lo demás. */
  async requireAllowed(ownerId: string): Promise<void> {
    if ((await this.needs(ownerId)) === 'identidad') throw new LumenError('FORBIDDEN');
  }

  private async requireSeller(ownerId: string): Promise<void> {
    const needs = await this.needs(ownerId);
    if (needs) throw new LumenError(needs === 'identidad' ? 'FORBIDDEN' : 'ACCOUNT_NOT_FOUND');
  }

  /** Abre la tienda, diciendo quién vende (NUC-06), o cambia sus datos. */
  async saveShop(ownerId: string, input: ShopInput): Promise<Shop> {
    await this.requireSeller(ownerId);
    if (!input.business && !(await this.shopOf(ownerId))) throw new LumenError('VALIDATION_FAILED');
    const [row] = await this.ctx.db
      .insert(shops)
      .values({ id: uuidv7(), ownerId, ...input, createdAt: this.ctx.clock.now() })
      // Una app sin este campo lo manda vacío: no borra la dirección que ya había.
      .onConflictDoUpdate({
        target: shops.ownerId,
        set: { ...input, returnAddress: input.returnAddress || undefined },
      })
      .returning();
    if (input.returnAddress) await this.orderService.setReturnAddress(row!.id, input.returnAddress);
    return shopView(row!, ownerId);
  }

  /** Sin exigir que pueda vender: con una medida también tiene que recuperar lo que le devuelven. */
  async saveReturnAddress(ownerId: string, returnAddress: string): Promise<void> {
    const { id } = await this.requireShop(ownerId);
    await this.ctx.db.update(shops).set({ returnAddress }).where(eq(shops.id, id));
    await this.orderService.setReturnAddress(id, returnAddress);
  }

  /** Vacaciones: deja de vender sin tocar sus productos ni los pedidos en marcha. */
  async pause(ownerId: string, paused: boolean): Promise<void> {
    const { id } = await this.requireShop(ownerId);
    if (!paused) await this.requireSeller(ownerId);
    await this.ctx.db.update(shops).set({ paused }).where(eq(shops.id, id));
  }

  async panel(ownerId: string): Promise<SellerPanel> {
    const [shop, needs] = await Promise.all([this.shopOf(ownerId), this.needs(ownerId)]);
    if (!shop) {
      return {
        shop: null,
        returnAddress: '',
        shopRemoved: false,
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
    const [[totals], contested, waiting, latest, onSale] = await Promise.all([
      this.ctx.db
        .select({
          toCollect: sumOf(
            and(isNull(orders.payoutId), isNull(orders.cancelledAt), isNull(orders.returnedAt)),
          ),
          collected: sumOf(isNotNull(orders.payoutId)),
        })
        .from(orders)
        .where(own),
      this.contestedCents(own, now),
      this.waiting(shop.id, now),
      this.page(shop.id, 0),
      this.products(eq(products.shopId, shop.id)),
    ]);
    // Lo que espera algo de la tienda va siempre y lo primero, por antiguo que sea.
    const listed = new Set(waiting.map((row) => row.id));
    const shown = [
      ...waiting.slice(0, PANEL_WAITING),
      ...latest.rows.filter((row) => !listed.has(row.id)),
    ];
    return {
      shop: shopView(shop, ownerId),
      returnAddress: shop.returnAddress,
      ...(shop.business ? { business: shop.business } : {}),
      shopRemoved: !!shop.removedAt,
      needs,
      pending: waiting.length,
      toCollectCents: totals!.toCollect - contested,
      collectedCents: totals!.collected,
      orders: await this.orderViews(shown, now),
      products: onSale,
    };
  }

  /** Lo que se está devolviendo o reclamando: puede que no se cobre, así que no se promete. */
  private async contestedCents(own: SQL, now: Date): Promise<number> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          own,
          isNull(orders.payoutId),
          isNull(orders.upheldAt),
          or(isNotNull(orders.claimedAt), isNotNull(orders.returnAskedAt)),
        ),
      );
    return rows
      .filter((row) => ['incidencia', 'devolucion'].includes(statusOf(row, now)))
      .reduce((sum, row) => sum + netOf(row), 0);
  }

  /** Los que esperan algo de la tienda, primero el que vence antes. */
  private async waiting(shopId: string, now: Date): Promise<OrderRow[]> {
    const rows = await this.ctx.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.shopId, shopId),
          isNull(orders.refundId),
          isNull(orders.payoutId),
          or(
            isNull(orders.shippedAt),
            isNotNull(orders.claimedAt),
            isNotNull(orders.returnAskedAt),
          ),
        ),
      )
      .orderBy(asc(orders.createdAt), asc(orders.id));
    const until = (row: OrderRow) => deadlineOf(row, now)?.getTime() ?? 0;
    return rows.filter((row) => waitsForShop(row, now)).sort((a, b) => until(a) - until(b));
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

  /** Todas las ventas, de la más nueva a la más antigua, o solo las que esperan algo. */
  async sales(ownerId: string, { page, waiting }: SalesQuery): Promise<SellerOrderPage> {
    const { id } = await this.requireShop(ownerId);
    const now = this.ctx.clock.now();
    if (!waiting) {
      const { rows, nextPage } = await this.page(id, page);
      return { orders: await this.orderViews(rows, now), nextPage };
    }
    const all = await this.waiting(id, now);
    const end = (page + 1) * ORDERS_PAGE;
    return {
      orders: await this.orderViews(all.slice(end - ORDERS_PAGE, end), now),
      nextPage: end < all.length ? page + 1 : null,
    };
  }

  /** Una venta, para abrirla desde un aviso o desde el movimiento con que se cobró. */
  async sale(ownerId: string, id: string): Promise<SellerOrder> {
    const [row] = await this.ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.sellerId, ownerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return (await this.orderViews([row], this.ctx.clock.now()))[0]!;
  }

  private async orderViews(rows: OrderRow[], now: Date): Promise<SellerOrder[]> {
    const items = await this.orderService.itemsOf(rows.map((row) => row.id));
    const itemsIn = (row: OrderRow) => items.get(row.id)!;
    // Cuál es lo retirado, si por eso se canceló.
    const removed = await this.orderService.removedProducts(
      rows
        .filter((row) => row.cancelledBy === 'lumen')
        .flatMap(itemsIn)
        .map((item) => item.productId),
    );
    return rows.map((row) => {
      const sold = itemsIn(row).map((item) => ({
        ...item,
        recalled: row.cancelledBy === 'lumen' && removed.has(item.productId),
      }));
      const view = orderView(row, sold, now);
      // Con la razón de su parte y el producto de vuelta, tiene que mandarlo otra vez.
      const resends = !!row.upheldAt && !!row.returnSentAt;
      const visible = resends || NEEDS_ADDRESS.has(view.status);
      return {
        ...view,
        recipient: visible ? view.recipient : '',
        address: visible ? view.address : '',
        // Los motivos pueden ser íntimos: solo mientras hay que contestarlos.
        claimText: view.status === 'incidencia' ? view.claimText : '',
        returnText: view.status === 'devolucion' ? view.returnText : '',
        claimPhotoIds: ['incidencia', 'devolucion'].includes(view.status) ? view.claimPhotoIds : [],
        netCents: netOf(row),
        adCommissionCents: row.adCommissionCents,
        shipBy: shipBy(row).toISOString(),
        payAt: payAt(row, now)?.toISOString() ?? null,
        paid: !!row.payoutId,
        waiting: waitsForShop(row, now),
      };
    });
  }

  /** Uno solo, para editarlo sin traer toda la tienda. */
  async product(ownerId: string, id: string): Promise<OwnProduct> {
    const shop = await this.requireShop(ownerId);
    const [found] = await this.products(and(eq(products.shopId, shop.id), eq(products.id, id)));
    if (!found) throw new LumenError('NOT_FOUND');
    return found;
  }

  private async products(which: SQL | undefined): Promise<OwnProduct[]> {
    const rows = await this.ctx.db
      .select()
      .from(products)
      .where(which)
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
   * Con ventas no se convierte en otra cosa: conserva su categoría y, de su primera venta, el nombre
   * o la portada. Si no, heredaría opiniones que no son suyas o borraría las malas (R2A-01, R2A-02).
   */
  private async assertSame(tx: TiendaTx, before: ProductRow, input: ProductInput): Promise<void> {
    const [first] = await tx
      .select({ name: orderItems.name, photoId: orderItems.photoId })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(orderItems.productId, before.id))
      .orderBy(asc(orders.createdAt), asc(orders.id))
      .limit(1);
    if (!first) return;
    const same = first.name === input.name || first.photoId === input.photoIds[0];
    if (!same || before.category !== input.category) throw new LumenError('CONFLICT');
  }

  /**
   * Guarda un producto con el identificador que trae: lo crea o, si ya es suyo, lo cambia; así
   * repetir un envío que se cortó no lo duplica ni suma existencias. Los pedidos hechos no cambian.
   */
  async saveProduct(ownerId: string, id: string, input: ProductInput): Promise<void> {
    const shop = await this.requireShop(ownerId);
    await this.requireSeller(ownerId);
    await this.photos.requireOwn(ownerId, input.photoIds, id);
    const { variants: options, ...change } = input;
    await this.ctx.db.transaction(async (tx) => {
      const read = () => tx.select().from(products).where(eq(products.id, id)).for('update');
      let [before] = await read();
      if (!before) {
        // Con la tienda bloqueada: dos altas a la vez no pasan del máximo ni repiten el producto.
        await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, shop.id)).for('update');
        [before] = await read();
      }
      if (before && before.shopId !== shop.id) throw new LumenError('NOT_FOUND');
      // Cambiarle las fotos o el texto borraría lo que se retiró, y su foto volvería a verse.
      if (before?.removedAt) throw new LumenError('FORBIDDEN');
      if (before?.saveKey && before.saveKey === input.saveKey) return;
      if (before) {
        await this.assertSame(tx, before, input);
        await tx
          .update(products)
          .set({ ...change, saveKey: input.saveKey ?? null })
          .where(eq(products.id, id));
      } else {
        await this.assertRoom(tx, shop.id);
        await tx
          .insert(products)
          .values({ id, shopId: shop.id, ...change, createdAt: this.ctx.clock.now() });
      }
      await this.saveVariants(tx, id, options);
      await tx.update(products).set({ soldOut: SOLD_OUT }).where(eq(products.id, id));
    });
  }

  private async assertRoom(tx: TiendaTx, shopId: string): Promise<void> {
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
      return { returnedAt: now, returnedBy: 'tienda' };
    });
  }

  /**
   * No está de acuerdo: se para todo hasta que decida el equipo de LUMEN. Si ya lo mira porque no
   * contestó a tiempo, aún puede contar su versión.
   */
  dispute(ownerId: string, orderId: string, disputeText: string): Promise<void> {
    return this.move(ownerId, orderId, (row, now) => {
      if (row.disputedAt && row.disputeText) return null;
      const status = statusOf(row, now);
      const arrived = status === 'devolucion' && row.returnSentAt;
      if (status !== 'incidencia' && !arrived) throw new LumenError('CONFLICT');
      return { disputedAt: row.disputedAt ?? now, disputeText };
    });
  }

  /** Baja: la tienda se queda sin dueño y sin nada a la venta. */
  async purge(ownerId: string): Promise<void> {
    const shop = await this.shopOf(ownerId);
    if (!shop) return;
    const own = eq(products.shopId, shop.id);
    // Quien compró guarda en su pedido el nombre y la opción de lo suyo.
    await this.ctx.db
      .delete(variants)
      .where(
        inArray(
          variants.productId,
          this.ctx.db.select({ id: products.id }).from(products).where(own),
        ),
      );
    await this.ctx.db
      .update(products)
      .set({
        active: false,
        // Las de lo retirado siguen apuntadas: así no vuelven a verse desde los pedidos.
        photoIds: sql`case when ${products.removedAt} is null then '{}'::uuid[] else ${products.photoIds} end`,
        name: '',
        description: '',
      })
      .where(own);
    await this.ctx.db
      .update(shops)
      .set({ ownerId: null, name: '', description: '', returnAddress: '', business: null })
      .where(eq(shops.id, shop.id));
  }
}

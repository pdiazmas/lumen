import {
  LumenError,
  SHOP_PRODUCTS_MAX,
  type OwnProduct,
  type ProductInput,
  type SellerPanel,
  type Shop,
  type ShopInput,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, count, desc, eq, notInArray } from 'drizzle-orm';
import { shopView, type CatalogService } from './catalog';
import type { TiendaContext } from './context';
import { orderView, type ShopOrderService } from './orders';
import type { PhotoService } from './photos';
import { orders, products, shops, variants } from './schema';
import { netOf, shipBy, statusOf, type OrderRow } from './status';

const LISTED = 100;
/** Mientras hay que enviar algo o recogerlo, la tienda necesita saber a dónde; después, no. */
const NEEDS_ADDRESS = new Set(['preparando', 'enviado', 'devolucion']);
const WAITS_FOR_SHOP = new Set(['preparando', 'devolucion']);
const NEVER_PAID = new Set(['cancelado', 'devuelto']);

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

  /** Abre la tienda o cambia sus datos. Vender exige la identidad verificada (NUC-06). */
  async saveShop(ownerId: string, input: ShopInput): Promise<Shop> {
    if (!(await this.ctx.isVerified(ownerId))) throw new LumenError('FORBIDDEN');
    const [row] = await this.ctx.db
      .insert(shops)
      .values({ id: uuidv7(), ownerId, ...input, createdAt: this.ctx.clock.now() })
      .onConflictDoUpdate({ target: shops.ownerId, set: input })
      .returning();
    return shopView(row!, ownerId);
  }

  async panel(ownerId: string): Promise<SellerPanel> {
    const shop = await this.shopOf(ownerId);
    if (!shop) {
      return {
        shop: null,
        pending: 0,
        toCollectCents: 0,
        collectedCents: 0,
        orders: [],
        products: [],
      };
    }
    const [rows, own] = await Promise.all([
      this.ctx.db
        .select()
        .from(orders)
        .where(eq(orders.shopId, shop.id))
        .orderBy(desc(orders.createdAt), desc(orders.id)),
      this.products(shop.id),
    ]);
    const now = this.ctx.clock.now();
    const net = (chosen: OrderRow[]) => chosen.reduce((sum, row) => sum + netOf(row), 0);
    const waiting = rows.filter((row) => WAITS_FOR_SHOP.has(statusOf(row, now)));
    // Lo que espera algo de la tienda va siempre, por antiguo que sea.
    const shown = [...new Set([...waiting, ...rows.slice(0, LISTED)])];
    const items = await this.orderService.itemsOf(shown.map((row) => row.id));
    return {
      shop: shopView(shop, ownerId),
      pending: waiting.length,
      toCollectCents: net(
        rows.filter((row) => !row.payoutId && !NEVER_PAID.has(statusOf(row, now))),
      ),
      collectedCents: net(rows.filter((row) => row.payoutId)),
      orders: shown.map((row) => {
        const view = orderView(row, items.get(row.id)!, now);
        const visible = NEEDS_ADDRESS.has(view.status);
        return {
          ...view,
          recipient: visible ? view.recipient : '',
          address: visible ? view.address : '',
          netCents: netOf(row),
          adCommissionCents: row.adCommissionCents,
          shipBy: shipBy(row).toISOString(),
          returnText: row.returnText,
          paid: !!row.payoutId,
        };
      }),
      products: own,
    };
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

  /** Crea un producto o, con `productId`, lo cambia. Los pedidos hechos no cambian. */
  async saveProduct(ownerId: string, input: ProductInput, productId?: string): Promise<string> {
    const shop = await this.requireShop(ownerId);
    await this.photos.requireOwn(ownerId, input.photoIds);
    const { variants: options, ...fields } = input;
    const id = productId ?? uuidv7();
    await this.ctx.db.transaction(async (tx) => {
      if (productId) {
        const changed = await tx
          .update(products)
          .set(fields)
          .where(and(eq(products.id, id), eq(products.shopId, shop.id)))
          .returning({ id: products.id });
        if (!changed.length) throw new LumenError('NOT_FOUND');
      } else {
        const [total] = await tx
          .select({ value: count() })
          .from(products)
          .where(eq(products.shopId, shop.id));
        if (total!.value >= SHOP_PRODUCTS_MAX) throw new LumenError('CONFLICT');
        await tx
          .insert(products)
          .values({ id, shopId: shop.id, ...fields, createdAt: this.ctx.clock.now() });
      }
      const before = await tx
        .select({ id: variants.id })
        .from(variants)
        .where(eq(variants.productId, id));
      const known = new Set(before.map((row) => row.id));
      const kept = options.flatMap((option) => (option.id ? [option.id] : []));
      if (kept.some((variantId) => !known.has(variantId)))
        throw new LumenError('VALIDATION_FAILED');
      await tx
        .delete(variants)
        .where(
          and(eq(variants.productId, id), kept.length ? notInArray(variants.id, kept) : undefined),
        );
      for (const [position, { id: variantId, name, stock }] of options.entries()) {
        await tx
          .insert(variants)
          .values({ id: variantId ?? uuidv7(), productId: id, name, stock, position })
          .onConflictDoUpdate({ target: variants.id, set: { name, stock, position } });
      }
    });
    return id;
  }

  async setActive(ownerId: string, productId: string, active: boolean): Promise<void> {
    const shop = await this.requireShop(ownerId);
    const changed = await this.ctx.db
      .update(products)
      .set({ active })
      .where(and(eq(products.id, productId), eq(products.shopId, shop.id)))
      .returning({ id: products.id });
    if (!changed.length) throw new LumenError('NOT_FOUND');
  }

  /** Cambia un pedido de la propia tienda, solo desde el estado que toca. */
  private async move(
    ownerId: string,
    orderId: string,
    from: 'preparando' | 'devolucion',
    patch: (now: Date) => Partial<OrderRow>,
  ): Promise<void> {
    await this.orderService.change(orderId, (row, now) => {
      if (row.sellerId !== ownerId) throw new LumenError('NOT_FOUND');
      if (statusOf(row, now) !== from) throw new LumenError('CONFLICT');
      return patch(now);
    });
  }

  ship(ownerId: string, orderId: string, tracking: string): Promise<void> {
    return this.move(ownerId, orderId, 'preparando', (shippedAt) => ({ shippedAt, tracking }));
  }

  /** No puede servirlo: se cancela y quien compró recupera su dinero. */
  reject(ownerId: string, orderId: string): Promise<void> {
    return this.move(ownerId, orderId, 'preparando', (cancelledAt) => ({ cancelledAt }));
  }

  /** Ha recibido lo devuelto: se devuelve el dinero. */
  acceptReturn(ownerId: string, orderId: string): Promise<void> {
    return this.move(ownerId, orderId, 'devolucion', (returnedAt) => ({ returnedAt }));
  }

  /** Baja: la tienda se queda sin dueño y sin nada a la venta. */
  async purge(ownerId: string): Promise<void> {
    const shop = await this.shopOf(ownerId);
    if (!shop) return;
    await this.ctx.db.update(products).set({ active: false }).where(eq(products.shopId, shop.id));
    await this.ctx.db
      .update(shops)
      .set({ ownerId: null, description: '' })
      .where(eq(shops.id, shop.id));
  }
}

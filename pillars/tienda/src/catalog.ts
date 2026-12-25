import {
  LumenError,
  PRODUCTS_PAGE,
  PRODUCT_PAGES_MAX,
  type AdProduct,
  type CartItem,
  type Product,
  type ProductCard,
  type ProductList,
  type ProductQuery,
  type ProductSort,
  type RatingSummary,
  type Shop,
} from '@lumen/contracts';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { TiendaContext, TiendaTx } from './context';
import { orderItems, orders, products, reviews, saved, shops, variants } from './schema';

type ProductRow = typeof products.$inferSelect;
type ShopRow = typeof shops.$inferSelect;
type Listed = { product: ProductRow; shop: ShopRow };

/** A la venta: encendido, sin retirar y con la tienda abierta. */
export const ON_SALE = and(products.active, isNull(products.removedAt), isNotNull(shops.ownerId));

const LATEST = desc(products.createdAt);
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

export const shopView = (row: ShopRow, viewerId: string): Shop => ({
  id: row.id,
  name: row.name,
  description: row.description,
  shippingCents: row.shippingCents,
  dispatchDays: row.dispatchDays,
  mine: row.ownerId === viewerId,
});

/** Lo que se ve en la Tienda: portada, búsqueda, fichas, guardados y el carrito con lo de ahora. */
export class CatalogService {
  constructor(private readonly ctx: TiendaContext) {}

  private listed() {
    return this.ctx.db
      .select({ product: products, shop: shops })
      .from(products)
      .innerJoin(shops, eq(shops.id, products.shopId))
      .$dynamic();
  }

  /**
   * Quita lo de quien no puede atender una venta: su cuenta está congelada o tiene una medida de
   * moderación. Quien vende sigue viendo lo suyo, y al levantarse la medida vuelve solo.
   */
  private async attended<Row extends { shop: ShopRow }>(viewerId: string | null, rows: Row[]) {
    const owners = [...new Set(rows.flatMap(({ shop }) => shop.ownerId ?? []))];
    const active = await this.ctx.activeAmong(owners.filter((id) => id !== viewerId));
    return rows.filter(({ shop: { ownerId } }) => ownerId === viewerId || active.has(ownerId!));
  }

  /**
   * «Recomendado» sube las categorías de lo que la persona ha comprado o guardado en la Tienda, y
   * dentro de ellas lo más vendido. No usa nada de los demás pilares.
   */
  private async order(viewerId: string, sort: ProductSort): Promise<SQL[]> {
    if (sort === 'nuevo') return [LATEST];
    if (sort === 'barato') return [asc(products.priceCents), LATEST];
    if (sort === 'caro') return [desc(products.priceCents), LATEST];
    const [liked, bought] = await Promise.all([
      this.ctx.db
        .selectDistinct({ category: products.category })
        .from(saved)
        .innerJoin(products, eq(products.id, saved.productId))
        .where(eq(saved.accountId, viewerId)),
      this.ctx.db
        .selectDistinct({ category: products.category })
        .from(orders)
        .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
        .innerJoin(products, eq(products.id, orderItems.productId))
        .where(eq(orders.buyerId, viewerId)),
    ]);
    const taste = [...new Set([...liked, ...bought].map((row) => row.category))];
    const popular = [desc(products.sold), LATEST];
    return taste.length ? [desc(inArray(products.category, taste)), ...popular] : popular;
  }

  async list(viewerId: string, query: ProductQuery): Promise<ProductList> {
    const { q, page } = query;
    const like = q ? `%${escapeLike(q)}%` : null;
    const mine = this.ctx.db
      .select({ id: saved.productId })
      .from(saved)
      .where(eq(saved.accountId, viewerId));
    const rows = await this.listed()
      .where(
        and(
          ON_SALE,
          query.category ? eq(products.category, query.category) : undefined,
          query.shopId ? eq(products.shopId, query.shopId) : undefined,
          query.saved ? inArray(products.id, mine) : undefined,
          like ? or(ilike(products.name, like), ilike(shops.name, like)) : undefined,
        ),
      )
      .orderBy(...(await this.order(viewerId, query.sort)), desc(products.id))
      // Una de más: dice si hay otra página sin contar.
      .limit(PRODUCTS_PAGE + 1)
      .offset(page * PRODUCTS_PAGE);
    const more = rows.length > PRODUCTS_PAGE && page < PRODUCT_PAGES_MAX;
    const seen = await this.attended(viewerId, rows.slice(0, PRODUCTS_PAGE));
    // Una página entera de quien no puede atender: la app la leería como «no hay nada» (RES-05).
    if (!seen.length && more) return this.list(viewerId, { ...query, page: page + 1 });
    return { products: await this.cards(viewerId, seen), nextPage: more ? page + 1 : null };
  }

  private async cards(viewerId: string, rows: Listed[]): Promise<ProductCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.product.id);
    const [kept, stock, ratings] = await Promise.all([
      this.ctx.db
        .select({ id: saved.productId })
        .from(saved)
        .where(and(eq(saved.accountId, viewerId), inArray(saved.productId, ids))),
      this.ctx.db
        .selectDistinct({ id: variants.productId })
        .from(variants)
        .where(and(inArray(variants.productId, ids), sql`${variants.stock} > 0`)),
      this.ratings(ids),
    ]);
    const isSaved = new Set(kept.map((row) => row.id));
    const inStock = new Set(stock.map((row) => row.id));
    return rows.map(({ product, shop }) => ({
      id: product.id,
      name: product.name,
      priceCents: product.priceCents,
      category: product.category,
      photoId: product.photoIds[0]!,
      shopName: shop.name,
      sold: product.sold,
      rating: ratings.get(product.id) ?? null,
      saved: isSaved.has(product.id),
      soldOut: !inStock.has(product.id),
    }));
  }

  private async ratings(ids: string[]): Promise<Map<string, RatingSummary>> {
    const rows = await this.ctx.db
      .select({
        id: reviews.productId,
        average: sql<number>`round(avg(${reviews.stars}), 1)::float`,
        count: sql<number>`count(*)::int`,
      })
      .from(reviews)
      .where(and(inArray(reviews.productId, ids), isNull(reviews.removedAt)))
      .groupBy(reviews.productId);
    return new Map(rows.map(({ id, ...summary }) => [id, summary]));
  }

  async get(viewerId: string, id: string): Promise<Product> {
    const found = await this.listed().where(and(eq(products.id, id), ON_SALE));
    const [row] = await this.attended(viewerId, found);
    if (!row) throw new LumenError('NOT_FOUND');
    const [[card], options] = await Promise.all([
      this.cards(viewerId, [row]),
      this.variantsOf([id]),
    ]);
    return {
      ...card!,
      description: row.product.description,
      photoIds: row.product.photoIds,
      variants: options.map(({ id: variantId, name, stock }) => ({ id: variantId, name, stock })),
      shop: shopView(row.shop, viewerId),
    };
  }

  variantsOf(productIds: string[]): Promise<(typeof variants.$inferSelect)[]> {
    return this.ctx.db
      .select()
      .from(variants)
      .where(inArray(variants.productId, productIds))
      .orderBy(asc(variants.position))
      .execute();
  }

  async shop(viewerId: string, id: string): Promise<Shop> {
    const found = await this.ctx.db
      .select({ shop: shops })
      .from(shops)
      .where(and(eq(shops.id, id), isNotNull(shops.ownerId)));
    const [row] = await this.attended(viewerId, found);
    if (!row) throw new LumenError('NOT_FOUND');
    return shopView(row.shop, viewerId);
  }

  /** Quien vende en este momento: es quien cobrará el pedido. */
  async sellerOf(tx: TiendaTx, shopId: string): Promise<string> {
    const [row] = await tx
      .select({ ownerId: shops.ownerId })
      .from(shops)
      .where(eq(shops.id, shopId));
    if (!row?.ownerId) throw new LumenError('CONFLICT');
    return row.ownerId;
  }

  async setSaved(accountId: string, productId: string, on: boolean): Promise<void> {
    if (!on) {
      await this.ctx.db
        .delete(saved)
        .where(and(eq(saved.accountId, accountId), eq(saved.productId, productId)));
      return;
    }
    await this.get(accountId, productId);
    await this.ctx.db.insert(saved).values({ accountId, productId }).onConflictDoNothing();
  }

  /** Lo que sigue a la venta de unas opciones, con su precio y existencias de ahora. */
  async cart(viewerId: string, variantIds: string[]): Promise<CartItem[]> {
    if (!variantIds.length) return [];
    const rows = await this.ctx.db
      .select({ variant: variants, product: products, shop: shops })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(shops, eq(shops.id, products.shopId))
      .where(and(inArray(variants.id, variantIds), ON_SALE));
    return (await this.attended(viewerId, rows)).map(({ variant, product, shop }) => ({
      variantId: variant.id,
      variantName: variant.name,
      stock: variant.stock,
      productId: product.id,
      productName: product.name,
      photoId: product.photoIds[0]!,
      priceCents: product.priceCents,
      shop: shopView(shop, viewerId),
    }));
  }

  /** Productos a la venta como los piden los anuncios: por identificador o todos los de una tienda. */
  async promoted(which: { ids: string[] } | { shopId: string }): Promise<AdProduct[]> {
    const chosen =
      'ids' in which ? inArray(products.id, which.ids) : eq(products.shopId, which.shopId);
    const inStock = sql`exists (select 1 from ${variants} where ${variants.productId} = ${products.id} and ${variants.stock} > 0)`;
    const rows = await this.listed()
      .where(and(ON_SALE, chosen, inStock))
      .orderBy(LATEST);
    return (await this.attended(null, rows)).map(({ product, shop }) => ({
      kind: 'producto',
      id: product.id,
      name: product.name,
      priceCents: product.priceCents,
      venueId: shop.id,
      venueName: shop.name,
    }));
  }
}

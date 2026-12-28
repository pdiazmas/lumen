import {
  LumenError,
  PRODUCTS_PAGE,
  PRODUCT_PAGES_MAX,
  SHOP_PROBLEMS_DAYS,
  SHOP_PROBLEMS_MIN_ORDERS,
  type AdProduct,
  type CartItem,
  type OffSale,
  type Product,
  type ProductCard,
  type ProductList,
  type ProductQuery,
  type RatingSummary,
  type SellerIdentity,
  type Shop,
  type ShopCategory,
} from '@lumen/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  sql,
  sum,
  type SQL,
} from 'drizzle-orm';
import { plain } from '@lumen/search';
import type { TiendaContext } from './context';
import { orderItems, orders, products, reviews, saved, shops, variants } from './schema';
import { matching } from './search';
import { DAY_MS } from './status';

/** La nota media, con un decimal, y de cuántas opiniones sale. */
const STARS = {
  average: sql<number>`round(avg(${reviews.stars}), 1)::float`,
  count: count(),
};

type ProductRow = typeof products.$inferSelect;
type ShopRow = typeof shops.$inferSelect;
type Listed = { product: ProductRow; shop: ShopRow };

const OPEN_SHOP = and(isNotNull(shops.ownerId), isNull(shops.removedAt));
/** Se puede ver: encendido, sin retirar y con la tienda abierta. */
const VISIBLE = and(products.active, isNull(products.removedAt), OPEN_SHOP);
/** A la venta: además, la tienda no está de vacaciones. */
const ON_SALE = and(VISIBLE, eq(shops.paused, false));

const LATEST = desc(products.createdAt);
/** Lo agotado se ve, pero después de lo que se puede comprar. */
const AVAILABLE_FIRST = asc(products.soldOut);
/** Las opiniones que cuentan en la nota: las visibles y de quien se lo quedó. */
export const COUNTED_REVIEW = and(
  isNull(reviews.removedAt),
  eq(reviews.returned, false),
  eq(reviews.authorOut, false),
);

export const shopView = (
  row: ShopRow,
  viewerId: string,
  problemPercent: number | null = null,
): Shop => ({
  id: row.id,
  name: row.name,
  description: row.description,
  shippingCents: row.shippingCents,
  dispatchDays: row.dispatchDays,
  mine: row.ownerId === viewerId,
  paused: row.paused,
  problemPercent,
});

/** De vacaciones no queda nada que comprar, tenga lo que tenga. */
const inStock = ({ stock }: { stock: number }, shop: ShopRow) => (shop.paused ? 0 : stock);

/** Un producto como lo enseña un anuncio. */
const advertised = ({ product, shop }: Listed): AdProduct => ({
  kind: 'producto',
  id: product.id,
  name: product.name,
  priceCents: product.priceCents,
  venueId: shop.id,
  venueName: shop.name,
  photoId: product.photoIds[0]!,
  shippingCents: shop.shippingCents,
});

/** Como mucho dos seguidos de la misma tienda, con lo agotado detrás: una sola no llena la portada. */
function spread(rows: Listed[]): Listed[] {
  const rest = [...rows];
  const mixed: Listed[] = [];
  while (rest.length) {
    const [before, last] = mixed.slice(-2).map(({ shop }) => shop.id);
    const { soldOut } = rest[0]!.product;
    const other =
      last && last === before
        ? rest.findIndex(({ shop, product }) => shop.id !== last && product.soldOut === soldOut)
        : 0;
    mixed.push(...rest.splice(Math.max(other, 0), 1));
  }
  return mixed;
}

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

  /** Las tiendas de quien tiene un bloqueo con esta persona no existen para ella (NUC-19). */
  private async notBlocked(viewerId: string): Promise<SQL | undefined> {
    const blocked = await this.ctx.people.blockedIds(viewerId);
    return blocked.length ? notInArray(shops.ownerId, blocked) : undefined;
  }

  /**
   * Quita lo de quien no puede atender una venta: cuenta cerrada, congelada, con una medida o sin
   * verificar. Quien vende sigue viendo lo suyo, y al levantarse la medida vuelve solo.
   */
  private async sellable<T extends { shop: ShopRow }>(
    viewerId: string | null,
    rows: T[],
  ): Promise<T[]> {
    const owners = [...new Set(rows.flatMap(({ shop }) => shop.ownerId ?? []))];
    const allowed = await this.ctx.people.sellers(owners.filter((id) => id !== viewerId));
    return rows.filter(({ shop: { ownerId } }) => ownerId === viewerId || allowed.has(ownerId!));
  }

  /**
   * «Recomendado» sube las categorías que le gustan a la persona, y dentro de ellas lo más vendido. Al
   * buscar va antes lo que se llama así que lo que solo lo menciona.
   */
  private order({ sort, q = '' }: ProductQuery, taste: ShopCategory[]): SQL[] {
    if (sort === 'nuevo') return [LATEST];
    // Con el envío: si no, se sale el primero poniendo el precio en los gastos.
    if (sort === 'barato')
      return [asc(sql`${products.priceCents} + ${shops.shippingCents}`), LATEST];
    if (sort === 'caro') return [desc(products.priceCents), LATEST];
    const named = matching(q, plain(products.name));
    return [
      AVAILABLE_FIRST,
      ...(named ? [desc(named)] : []),
      ...(taste.length ? [desc(inArray(products.category, taste))] : []),
      desc(products.sold),
      LATEST,
    ];
  }

  /** Las categorías de lo que ha comprado o guardado en la Tienda. No usa nada de los demás pilares. */
  private async tasteOf(viewerId: string): Promise<ShopCategory[]> {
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
    return [...new Set([...liked, ...bought].map((row) => row.category))].sort();
  }

  async list(viewerId: string, query: ProductQuery): Promise<ProductList> {
    const { page } = query;
    // Los gustos de la primera página valen para las demás: guardar algo a mitad no baraja la lista.
    const taste =
      query.sort === 'recomendado' ? (query.taste ?? (await this.tasteOf(viewerId))) : [];
    const mine = this.ctx.db
      .select({ id: saved.productId })
      .from(saved)
      .where(eq(saved.accountId, viewerId));
    const rows = await this.listed()
      .where(
        and(
          // Lo que guardó sigue ahí mientras la tienda está de vacaciones.
          query.saved ? VISIBLE : ON_SALE,
          await this.notBlocked(viewerId),
          query.category ? eq(products.category, query.category) : undefined,
          query.shopId ? eq(products.shopId, query.shopId) : undefined,
          query.saved ? inArray(products.id, mine) : undefined,
          query.freeShipping ? eq(shops.shippingCents, 0) : undefined,
          query.maxPriceCents ? lte(products.priceCents, query.maxPriceCents) : undefined,
          matching(query.q ?? '', products.plain, shops.plain),
        ),
      )
      .orderBy(...this.order(query, taste), desc(products.id))
      // Una de más: dice si hay otra página sin contar.
      .limit(PRODUCTS_PAGE + 1)
      .offset(page * PRODUCTS_PAGE);
    const more = rows.length > PRODUCTS_PAGE && page < PRODUCT_PAGES_MAX;
    const seen = await this.sellable(viewerId, rows.slice(0, PRODUCTS_PAGE));
    const mixed = query.sort === 'recomendado' && !query.shopId ? spread(seen) : seen;
    // Una página entera de quien no puede atender: la app la leería como «no hay nada» (RES-05).
    if (!seen.length && more) return this.list(viewerId, { ...query, taste, page: page + 1 });
    const cards = await this.cards(viewerId, mixed);
    return { products: cards, nextPage: more ? page + 1 : null, taste };
  }

  private async cards(viewerId: string, rows: Listed[]): Promise<ProductCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.product.id);
    const [kept, ratings] = await Promise.all([
      this.ctx.db
        .select({ id: saved.productId })
        .from(saved)
        .where(and(eq(saved.accountId, viewerId), inArray(saved.productId, ids))),
      this.ratings(ids),
    ]);
    const isSaved = new Set(kept.map((row) => row.id));
    return rows.map(({ product, shop }) => ({
      id: product.id,
      name: product.name,
      priceCents: product.priceCents,
      category: product.category,
      photoId: product.photoIds[0]!,
      shopName: shop.name,
      shippingCents: shop.shippingCents,
      sold: product.sold,
      rating: ratings.get(product.id) ?? null,
      saved: isSaved.has(product.id),
      soldOut: product.soldOut || shop.paused,
      paused: shop.paused,
    }));
  }

  private async ratings(ids: string[]): Promise<Map<string, RatingSummary>> {
    const rows = await this.ctx.db
      .select({ id: reviews.productId, ...STARS })
      .from(reviews)
      .where(and(inArray(reviews.productId, ids), COUNTED_REVIEW))
      .groupBy(reviews.productId);
    return new Map(rows.map(({ id, ...summary }) => [id, summary]));
  }

  async get(viewerId: string, id: string): Promise<Product> {
    const [row] = await this.sellable(
      viewerId,
      await this.listed().where(and(eq(products.id, id), VISIBLE, await this.notBlocked(viewerId))),
    );
    if (!row) throw new LumenError('NOT_FOUND');
    const [[card], options, problems] = await Promise.all([
      this.cards(viewerId, [row]),
      this.variantsOf([id]),
      this.problemPercent(row.shop.id),
    ]);
    return {
      ...card!,
      description: row.product.description,
      photoIds: row.product.photoIds,
      variants: options.map((option) => ({
        id: option.id,
        name: option.name,
        stock: inStock(option, row.shop),
      })),
      shop: shopView(row.shop, viewerId, problems),
    };
  }

  /** De cada cien pedidos recientes de una tienda, los que no envió o no llegaron (R2A-21). */
  async problemPercent(shopId: string): Promise<number | null> {
    const since = new Date(this.ctx.clock.now().getTime() - SHOP_PROBLEMS_DAYS * DAY_MS);
    const failed = or(
      inArray(orders.cancelledBy, ['tienda', 'plazo']),
      and(isNotNull(orders.returnedAt), isNotNull(orders.claimedAt)),
    );
    const [row] = await this.ctx.db
      .select({
        total: count(),
        failed: sql<number>`(count(*) filter (where ${failed}))::int`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.shopId, shopId),
          gt(orders.createdAt, since),
          sql`${orders.cancelledBy} is distinct from 'comprador'`,
        ),
      );
    if (row!.total < SHOP_PROBLEMS_MIN_ORDERS) return null;
    return Math.round((row!.failed * 100) / row!.total);
  }

  variantsOf(productIds: string[]): Promise<(typeof variants.$inferSelect)[]> {
    return this.ctx.db
      .select()
      .from(variants)
      .where(inArray(variants.productId, productIds))
      .orderBy(asc(variants.position))
      .execute();
  }

  /** Una tienda abierta que esa persona puede ver. */
  private async openShop(viewerId: string, id: string): Promise<ShopRow> {
    const [row] = await this.sellable(
      viewerId,
      await this.ctx.db
        .select({ shop: shops })
        .from(shops)
        .where(and(eq(shops.id, id), OPEN_SHOP, await this.notBlocked(viewerId))),
    );
    if (!row) throw new LumenError('NOT_FOUND');
    return row.shop;
  }

  async shop(viewerId: string, id: string): Promise<Shop> {
    const shop = await this.openShop(viewerId, id);
    const [problems, praise] = await Promise.all([this.problemPercent(id), this.praise(id)]);
    return { ...shopView(shop, viewerId, problems), ...praise };
  }

  /** Quién vende, para saberlo antes de pagar (NUC-06). */
  async seller(viewerId: string, id: string): Promise<SellerIdentity> {
    const { business } = await this.openShop(viewerId, id);
    return { business };
  }

  /** Lo que se ha vendido en la tienda y la nota media de todas las opiniones que ha tenido. */
  private async praise(shopId: string): Promise<Pick<Shop, 'rating' | 'sold'>> {
    const listed = and(eq(products.shopId, shopId), isNull(products.removedAt));
    const [[sales], [stars]] = await Promise.all([
      this.ctx.db
        .select({ sold: sum(products.sold) })
        .from(products)
        .where(listed),
      this.ctx.db
        .select(STARS)
        .from(reviews)
        .innerJoin(products, eq(products.id, reviews.productId))
        .where(and(listed, COUNTED_REVIEW)),
    ]);
    return {
      sold: Number(sales!.sold ?? 0),
      rating: stars!.count ? stars! : null,
    };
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

  /** Lo que sigue publicado de unas opciones, con su precio y existencias de ahora. */
  async cart(viewerId: string, variantIds: string[]): Promise<CartItem[]> {
    if (!variantIds.length) return [];
    const rows = await this.sellable(
      viewerId,
      await this.ctx.db
        .select({ variant: variants, product: products, shop: shops })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(shops, eq(shops.id, products.shopId))
        .where(and(inArray(variants.id, variantIds), VISIBLE, await this.notBlocked(viewerId))),
    );
    return rows.map(({ variant, product, shop }) => ({
      variantId: variant.id,
      variantName: variant.name,
      stock: inStock(variant, shop),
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
    const rows = await this.sellable(
      null,
      await this.listed()
        .where(and(ON_SALE, chosen, eq(products.soldOut, false)))
        .orderBy(LATEST),
    );
    return rows.map(advertised);
  }

  /** Los de una tienda que ahora no se pueden comprar, y por qué: quien se anuncia sabe qué arreglar. */
  async unsold(shopId: string): Promise<OffSale[]> {
    const rows = await this.listed().where(eq(products.shopId, shopId));
    return rows.flatMap((row) => {
      const { product, shop } = row;
      const isListed = product.active && !product.removedAt;
      if (isListed && !shop.paused && !product.soldOut) return [];
      const why = !isListed ? 'sin-producto' : shop.paused ? 'vacaciones' : 'agotado';
      return [{ product: advertised(row), why }];
    });
  }
}

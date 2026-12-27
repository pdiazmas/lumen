import type { ProductReport, ShopCategory } from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Esquema de la Tienda, en su propia base de datos (NFR-08). */
export const tienda = pgSchema('tienda');

const at = (name: string) => timestamp(name, { withTimezone: true });

/** Una tienda por cuenta. Al darse de baja se queda sin dueño y deja de verse. */
export const shops = tienda.table('shops', {
  id: uuid('id').primaryKey(),
  ownerId: uuid('owner_id').unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  shippingCents: integer('shipping_cents').notNull(),
  dispatchDays: integer('dispatch_days').notNull(),
  createdAt: at('created_at').notNull(),
});

export const photos = tienda.table(
  'photos',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    objectKey: text('object_key').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('photos_owner').on(t.ownerId)],
);

export const products = tienda.table(
  'products',
  {
    id: uuid('id').primaryKey(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    name: text('name').notNull(),
    description: text('description').notNull(),
    category: text('category').$type<ShopCategory>().notNull(),
    priceCents: integer('price_cents').notNull(),
    photoIds: uuid('photo_ids').array().notNull(),
    /** Unidades vendidas sin lo cancelado ni lo devuelto. */
    sold: integer('sold').notNull().default(0),
    /** Lo enciende y apaga quien vende. */
    active: boolean('active').notNull().default(true),
    /** Lo ha retirado moderación (TRV-07): quien vende no puede volver a ponerlo. */
    removedAt: at('removed_at'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('products_shop').on(t.shopId),
    index('products_category').on(t.category, t.sold),
    index('products_photos').using('gin', t.photoIds),
    check('products_price', sql`${t.priceCents} > 0`),
  ],
);

/** Tallas, colores o modelos; el producto sin opciones tiene una sola, sin nombre. */
export const variants = tienda.table(
  'variants',
  {
    id: uuid('id').primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    name: text('name').notNull(),
    stock: integer('stock').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [index('variants_product').on(t.productId), check('variants_stock', sql`${t.stock} >= 0`)],
);

export const saved = tienda.table(
  'saved',
  {
    accountId: uuid('account_id').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.productId] })],
);

/**
 * Un pago de la Tienda. Se escribe antes de cobrar: si el servidor se para a medias, lo que no llegó
 * a ser pedido se anula y se devuelve. Una compra anulada nunca vuelve a servir.
 */
export const purchases = tienda.table(
  'purchases',
  {
    id: uuid('id').primaryKey(),
    buyerId: uuid('buyer_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    totalCents: integer('total_cents').notNull(),
    paymentId: uuid('payment_id'),
    voidedAt: at('voided_at'),
    /** Anulada y comprobado que no se debe nada. */
    settled: boolean('settled').notNull().default(false),
    createdAt: at('created_at').notNull(),
  },
  (t) => [uniqueIndex('purchases_key').on(t.buyerId, t.idempotencyKey)],
);

/** Lo que una compra lleva de cada tienda. El estado sale de las fechas. */
export const orders = tienda.table(
  'orders',
  {
    id: uuid('id').primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id),
    buyerId: uuid('buyer_id').notNull(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id),
    /** Quien vendía al hacerse el pedido: es quien cobra. */
    sellerId: uuid('seller_id').notNull(),
    shopName: text('shop_name').notNull(),
    recipient: text('recipient').notNull(),
    address: text('address').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    shippingCents: integer('shipping_cents').notNull(),
    /** Comisiones de LUMEN fijadas al comprar: cambiarlas no toca lo ya vendido. */
    commissionCents: integer('commission_cents').notNull(),
    adCommissionCents: integer('ad_commission_cents').notNull(),
    tracking: text('tracking').notNull().default(''),
    createdAt: at('created_at').notNull(),
    shippedAt: at('shipped_at'),
    deliveredAt: at('delivered_at'),
    cancelledAt: at('cancelled_at'),
    returnAskedAt: at('return_asked_at'),
    returnText: text('return_text').notNull().default(''),
    returnedAt: at('returned_at'),
    /** Movimientos de la Cartera: la devolución a quien compró y el ingreso a quien vende. */
    refundId: uuid('refund_id'),
    payoutId: uuid('payout_id'),
  },
  (t) => [
    index('orders_buyer').on(t.buyerId),
    index('orders_shop').on(t.shopId),
    // Lo que repasa el servidor cada hora: lo que aún no está ni devuelto ni ingresado.
    index('orders_open')
      .on(t.createdAt)
      .where(sql`${t.refundId} is null and ${t.payoutId} is null`),
  ],
);

export const orderItems = tienda.table(
  'order_items',
  {
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    variantId: uuid('variant_id').notNull(),
    productId: uuid('product_id').notNull(),
    name: text('name').notNull(),
    variantName: text('variant_name').notNull(),
    photoId: uuid('photo_id').notNull(),
    quantity: integer('quantity').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.variantId] }),
    index('order_items_product').on(t.productId),
  ],
);

export const reviews = tienda.table(
  'reviews',
  {
    id: uuid('id').primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    authorId: uuid('author_id').notNull(),
    stars: integer('stars').notNull(),
    text: text('text').notNull(),
    updatedAt: at('updated_at').notNull(),
    /** Retirada por moderación: nadie la ve ni cuenta en la media. */
    removedAt: at('removed_at'),
  },
  (t) => [
    uniqueIndex('reviews_author').on(t.productId, t.authorId),
    check('reviews_stars', sql`${t.stars} between 1 and 5`),
  ],
);

/** Denuncias de productos: el caso lo lleva moderación; aquí queda lo que se contó. */
export const reports = tienda.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    /** Nulo si quien denunció se ha dado de baja. */
    reporterId: uuid('reporter_id'),
    reason: text('reason').$type<ProductReport['reason']>().notNull(),
    text: text('text').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [uniqueIndex('reports_once').on(t.productId, t.reporterId)],
);

import type {
  Business,
  OrderCanceller,
  OrderRefunder,
  ProductReport,
  ShopCategory,
} from '@lumen/contracts';
import { plain } from '@lumen/search';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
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
  returnAddress: text('return_address').notNull().default(''),
  /** Quién vende (NUC-06); nulo si abrió antes de que se pidiera y aún no lo ha puesto. */
  business: jsonb('business').$type<Business>(),
  /** El nombre en minúsculas y sin tildes, para buscar. */
  plain: text('plain')
    .notNull()
    .generatedAlwaysAs((): SQL => plain(shops.name)),
  /** De vacaciones: no vende, pero sigue atendiendo lo vendido. */
  paused: boolean('paused').notNull().default(false),
  /** La ha retirado moderación: no se ve ni se compra nada suyo. */
  removedAt: at('removed_at'),
  createdAt: at('created_at').notNull(),
});

export const photos = tienda.table(
  'photos',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    objectKey: text('object_key').notNull(),
    bytes: integer('bytes').notNull(),
    /** Lo que ocupa su versión pequeña, para las listas; nulo en las subidas antes de tenerla. */
    smallBytes: integer('small_bytes'),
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
    /** Sin unidades de ninguna opción: lo agotado va al final de las listas. */
    soldOut: boolean('sold_out').notNull().default(false),
    /** Nombre y descripción en minúsculas y sin tildes, para buscar. */
    plain: text('plain')
      .notNull()
      .generatedAlwaysAs((): SQL => plain(sql`${products.name} || ' ' || ${products.description}`)),
    /** La clave del último guardado: repetirlo no vuelve a sumar existencias. */
    saveKey: uuid('save_key'),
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
    index('products_popular')
      .on(
        t.soldOut,
        t.sold.desc().nullsFirst(),
        t.createdAt.desc().nullsFirst(),
        t.id.desc().nullsFirst(),
      )
      .where(sql`${t.active} and ${t.removedAt} is null`),
    index('products_new')
      .on(t.createdAt, t.id)
      .where(sql`${t.active} and ${t.removedAt} is null`),
    index('products_cheap')
      .on(t.priceCents, t.createdAt.desc().nullsFirst())
      .where(sql`${t.active} and ${t.removedAt} is null`),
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
  (t) => [
    uniqueIndex('purchases_key').on(t.buyerId, t.idempotencyKey),
    uniqueIndex('purchases_payment').on(t.paymentId),
    index('purchases_unsettled')
      .on(t.createdAt)
      .where(sql`${t.paymentId} is null and not ${t.settled}`),
  ],
);

/** Cobros con tarjeta de la edición sin Banco (D-297). De la tarjeta no se guarda nada. */
export const cardPayments = tienda.table(
  'card_payments',
  {
    id: uuid('id').primaryKey(),
    buyerId: uuid('buyer_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    amountCents: integer('amount_cents').notNull(),
    /** La página de pago en el proveedor. */
    sessionRef: text('session_ref'),
    /** El cobro en el proveedor; nulo mientras no se ha cobrado. */
    chargeRef: text('charge_ref'),
    openedAt: at('opened_at').notNull(),
  },
  (t) => [
    uniqueIndex('card_payments_key').on(t.buyerId, t.idempotencyKey),
    index('card_payments_open')
      .on(t.openedAt)
      .where(sql`${t.chargeRef} is null`),
  ],
);

/** Dónde cobra cada vendedor en el proveedor: sus datos y su cuenta bancaria solo los tiene él. */
export const sellerAccounts = tienda.table('seller_accounts', {
  ownerId: uuid('owner_id').primaryKey(),
  accountRef: text('account_ref').notNull(),
  /** La última vez que se miró, podía cobrar. */
  ready: boolean('ready').notNull().default(false),
  createdAt: at('created_at').notNull(),
});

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
    /** El último día en que la tienda dijo que saldría, con sus días laborables de entonces. */
    promisedBy: at('promised_by'),
    shippedAt: at('shipped_at'),
    deliveredAt: at('delivered_at'),
    cancelledAt: at('cancelled_at'),
    cancelledBy: text('cancelled_by').$type<OrderCanceller>(),
    /** «No me ha llegado»: para el ingreso a la tienda hasta que se resuelva. */
    claimedAt: at('claimed_at'),
    claimText: text('claim_text').notNull().default(''),
    returnAskedAt: at('return_asked_at'),
    returnText: text('return_text').notNull().default(''),
    /** Las fotos que puso quien compró al reclamar o al devolver, lo último que haya pedido. */
    claimPhotoIds: uuid('claim_photo_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** A dónde se manda, como la tenía la tienda; vacía mientras no la ponga. */
    returnAddress: text('return_address').notNull().default(''),
    /** Cuándo puso o cambió esa dirección con la devolución ya pedida. */
    returnAddressAt: at('return_address_at'),
    /** Ha habido a dónde mandarla: se recuerda aunque una baja o el tiempo borren la dirección. */
    returnable: boolean('returnable').notNull().default(false),
    returnSentAt: at('return_sent_at'),
    returnTracking: text('return_tracking').notNull().default(''),
    /** La tienda no está de acuerdo: decide el equipo de LUMEN. */
    disputedAt: at('disputed_at'),
    disputeText: text('dispute_text').notNull().default(''),
    /** Cuándo decidió el equipo, y qué les dijo a las dos partes. */
    decidedAt: at('decided_at'),
    decisionText: text('decision_text').notNull().default(''),
    /** El equipo lo abrió, o lo volvió a abrir: ahí el desacuerdo no lo ha puesto la tienda. */
    reviewedAt: at('reviewed_at'),
    /** El equipo dio la razón a la tienda en una devolución: se le ingresa y ya no se devuelve. */
    upheldAt: at('upheld_at'),
    /** Se devolvió el dinero entero. */
    returnedAt: at('returned_at'),
    returnedBy: text('returned_by').$type<OrderRefunder>(),
    /** Movimientos de la Cartera: la devolución a quien compró y el ingreso a quien vende. */
    refundId: uuid('refund_id'),
    payoutId: uuid('payout_id'),
    /** Cuándo se devolvió o se ingresó: pasado un tiempo se borran los datos de entrega. */
    settledAt: at('settled_at'),
  },
  (t) => [
    index('orders_buyer').on(t.buyerId, t.createdAt, t.id),
    index('orders_shop').on(t.shopId, t.createdAt, t.id),
    index('orders_seller').on(t.sellerId),
    index('orders_purchase').on(t.purchaseId),
    // Lo que aún no ha salido de cada tienda y lo decidido por el equipo: siempre es poco.
    index('orders_unsent')
      .on(t.sellerId, t.promisedBy)
      .where(sql`${t.shippedAt} is null and ${t.cancelledAt} is null`),
    index('orders_decided_open')
      .on(t.decidedAt)
      .where(sql`${t.decidedAt} is not null and ${t.returnedAt} is null and ${t.payoutId} is null`),
    index('orders_settled').on(t.settledAt),
    index('orders_claim_photos').using('gin', t.claimPhotoIds),
    // El número que da quien escribe a soporte: el final del identificador.
    index('orders_number').on(sql`right(${t.id}::text, 8)`),
    // Lo que repasa el servidor cada hora: lo que aún no está ni devuelto ni ingresado.
    index('orders_open')
      .on(t.createdAt)
      .where(sql`${t.refundId} is null and ${t.payoutId} is null`),
    index('orders_disputed')
      .on(t.disputedAt)
      .where(sql`${t.disputedAt} is not null`),
    // Segunda barrera, como en el libro de Banco: un pedido imposible no se puede ni escribir.
    check(
      'orders_amounts',
      sql`${t.subtotalCents} > 0 and ${t.shippingCents} >= 0 and ${t.commissionCents} >= 0 and ${t.adCommissionCents} >= 0 and ${t.commissionCents} + ${t.adCommissionCents} <= ${t.subtotalCents}`,
    ),
    check('orders_paid_once', sql`${t.refundId} is null or ${t.payoutId} is null`),
    check('orders_decided', sql`${t.upheldAt} is null or ${t.decidedAt} is not null`),
    check('orders_cancelled', sql`${t.cancelledAt} is null or ${t.shippedAt} is null`),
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
    /** El anuncio de Reels del que salió la venta, y lo que cobró LUMEN por él (EMP-06). */
    adId: uuid('ad_id'),
    adCommissionCents: integer('ad_commission_cents').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.variantId] }),
    index('order_items_product').on(t.productId),
    index('order_items_photo').on(t.photoId),
    index('order_items_ad')
      .on(t.adId)
      .where(sql`${t.adId} is not null`),
    check('order_items_amounts', sql`${t.quantity} > 0 and ${t.unitPriceCents} > 0`),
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
    /** Quien la escribió devolvió el producto: se lee, pero no cuenta en la nota. */
    returned: boolean('returned').notNull().default(false),
    /** Quien la escribió tiene una medida o ha cerrado su cuenta: tampoco cuenta. */
    authorOut: boolean('author_out').notNull().default(false),
    /** Retirada por moderación: nadie la ve ni cuenta en la media. */
    removedAt: at('removed_at'),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('reviews_author').on(t.productId, t.authorId),
    index('reviews_recent').on(t.productId, t.updatedAt),
    index('reviews_by').on(t.authorId),
    check('reviews_stars', sql`${t.stars} between 1 and 5`),
  ],
);

/** Denuncias: el caso lo lleva moderación; aquí queda lo que se contó y cómo era lo denunciado. */
export const reports = tienda.table(
  'reports',
  {
    id: uuid('id').primaryKey(),
    /** Solo uno de los tres: un producto, una opinión o una tienda. */
    productId: uuid('product_id').references(() => products.id),
    reviewId: uuid('review_id'),
    shopId: uuid('shop_id').references(() => shops.id),
    /** Nulo si quien denunció se ha dado de baja. */
    reporterId: uuid('reporter_id'),
    reason: text('reason').$type<ProductReport['reason']>().notNull(),
    text: text('text').notNull(),
    /** El texto y las fotos de ese momento, por si después se cambian. */
    photoIds: uuid('photo_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('reports_once').on(t.productId, t.reporterId),
    uniqueIndex('reports_review_once').on(t.reviewId, t.reporterId),
    uniqueIndex('reports_shop_once').on(t.shopId, t.reporterId),
    index('reports_photos').using('gin', t.photoIds),
  ],
);

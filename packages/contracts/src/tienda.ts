import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import {
  IdSchema,
  IsoDateTimeSchema,
  RatingSummarySchema,
  StarsSchema,
  visibleText,
} from './common';

/**
 * Tienda (TIE): personas y negocios que venden productos con envío, y quien los compra con su
 * cuenta de LUMEN. Los precios y las existencias los pone siempre el servidor.
 */

export const SHOP_CATEGORIES = [
  'moda',
  'belleza',
  'hogar',
  'electronica',
  'deporte',
  'infantil',
  'mascotas',
  'artesania',
] as const;
export const ShopCategorySchema = z.enum(SHOP_CATEGORIES);
export type ShopCategory = z.infer<typeof ShopCategorySchema>;

export const PRODUCT_NAME_MAX = 80;
export const PRODUCT_TEXT_MAX = 1000;
export const PRODUCT_PHOTOS_MAX = 6;
export const PRODUCT_VARIANTS_MAX = 20;
export const PRODUCT_PRICE_MIN_CENTS = 100;
export const PRODUCT_PRICE_MAX_CENTS = 200_000;
export const PRODUCT_STOCK_MAX = 9_999;
export const SHOP_PRODUCTS_MAX = 200;
export const SHOP_SHIPPING_MAX_CENTS = 3_000;

/** Un producto en la portada, la búsqueda o los guardados. */
export const ProductCardSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    priceCents: z.number().int(),
    category: ShopCategorySchema,
    /** La portada: la primera de sus fotos. */
    photoId: IdSchema,
    shopName: z.string(),
    /** Unidades vendidas sin contar lo cancelado ni lo devuelto. */
    sold: z.number().int(),
    rating: RatingSummarySchema.nullable(),
    saved: z.boolean(),
    soldOut: z.boolean(),
  })
  .strict();
export type ProductCard = z.infer<typeof ProductCardSchema>;

export const PRODUCT_SORTS = ['recomendado', 'nuevo', 'barato', 'caro'] as const;
export const ProductSortSchema = z.enum(PRODUCT_SORTS);
export type ProductSort = z.infer<typeof ProductSortSchema>;
export const PRODUCTS_PAGE = 20;
export const PRODUCT_PAGES_MAX = 50;

export const ProductQuerySchema = z
  .object({
    q: z.string().trim().max(40).optional(),
    category: ShopCategorySchema.optional(),
    shopId: IdSchema.optional(),
    /** Solo los guardados. */
    saved: z.literal('1').optional(),
    sort: ProductSortSchema.default('recomendado'),
    page: z.coerce.number().int().min(0).max(PRODUCT_PAGES_MAX).default(0),
  })
  .strict();
export type ProductQuery = z.infer<typeof ProductQuerySchema>;
export const ProductListSchema = z
  .object({ products: z.array(ProductCardSchema), nextPage: z.number().int().nullable() })
  .strict();
export type ProductList = z.infer<typeof ProductListSchema>;

/** La tienda que ve quien compra. */
export const ShopSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    description: z.string(),
    /** Gastos de envío por pedido; 0 si el envío es gratis. */
    shippingCents: z.number().int(),
    /** Días laborables en los que sale el pedido. */
    dispatchDays: z.number().int(),
    /** Es de quien pregunta: puede gestionarla, pero no comprarse a sí mismo. */
    mine: z.boolean(),
  })
  .strict();
export type Shop = z.infer<typeof ShopSchema>;

/** Una talla, un color o un modelo; el producto sin opciones lleva una sola, sin nombre. */
export const ProductVariantSchema = z
  .object({ id: IdSchema, name: z.string(), stock: z.number().int() })
  .strict();
export type ProductVariant = z.infer<typeof ProductVariantSchema>;

export const ProductSchema = ProductCardSchema.extend({
  description: z.string(),
  photoIds: z.array(IdSchema),
  variants: z.array(ProductVariantSchema),
  shop: ShopSchema,
}).strict();
export type Product = z.infer<typeof ProductSchema>;

/** Opinión verificada: solo de quien ha recibido el producto, y sin su nombre. */
export const PRODUCT_REVIEW_MAX = 500;
export const ProductReviewInputSchema = z
  .object({ stars: StarsSchema, text: z.string().trim().max(PRODUCT_REVIEW_MAX) })
  .strict();
export type ProductReviewInput = z.infer<typeof ProductReviewInputSchema>;
export const ProductReviewsSchema = z
  .object({
    reviews: z.array(
      z
        .object({
          id: IdSchema,
          stars: StarsSchema,
          text: z.string(),
          mine: z.boolean(),
          updatedAt: IsoDateTimeSchema,
        })
        .strict(),
    ),
    canReview: z.boolean(),
  })
  .strict();
export type ProductReviews = z.infer<typeof ProductReviewsSchema>;

export const PRODUCT_REPORT_REASONS = [
  'fraude',
  'ilegal',
  'suplantacion',
  'sexual',
  'otro',
] as const;
export const ProductReportSchema = z
  .object({ reason: z.enum(PRODUCT_REPORT_REASONS), text: z.string().trim().max(300) })
  .strict();
export type ProductReport = z.infer<typeof ProductReportSchema>;

/* ---------- Comprar ---------- */

export const PURCHASE_LINES_MAX = 30;
export const PURCHASE_QUANTITY_MAX = 10;
export const SHIPPING_ADDRESS_MAX = 200;

/** Lo que hay en el carrito, con los precios y las existencias de ahora. */
export const CartQuerySchema = z
  .object({ variantIds: z.array(IdSchema).max(PURCHASE_LINES_MAX) })
  .strict();
export type CartQuery = z.infer<typeof CartQuerySchema>;
export const CartItemSchema = z
  .object({
    variantId: IdSchema,
    variantName: z.string(),
    stock: z.number().int(),
    productId: IdSchema,
    productName: z.string(),
    photoId: IdSchema,
    priceCents: z.number().int(),
    shop: ShopSchema,
  })
  .strict();
export type CartItem = z.infer<typeof CartItemSchema>;
export const CartItemsSchema = z.object({ items: z.array(CartItemSchema) }).strict();
export type CartItems = z.infer<typeof CartItemsSchema>;

export const PurchaseLineSchema = z
  .object({
    variantId: IdSchema,
    quantity: z.number().int().min(1).max(PURCHASE_QUANTITY_MAX),
    /** El anuncio de Reels desde el que se añadió, si vino de uno (EMP-06). */
    adId: IdSchema.optional(),
  })
  .strict();
export type PurchaseLine = z.infer<typeof PurchaseLineSchema>;

/** Una compra puede llevar productos de varias tiendas: se paga una vez y sale un pedido por tienda. */
export const PurchaseCreateSchema = z
  .object({
    lines: z.array(PurchaseLineSchema).min(1).max(PURCHASE_LINES_MAX),
    recipient: visibleText(80, 2),
    address: visibleText(SHIPPING_ADDRESS_MAX, 5),
    /** Lo que la persona ha visto que iba a pagar: si ha cambiado, la compra no se hace. */
    expectedTotalCents: CentsSchema,
    idempotencyKey: IdempotencyKeySchema,
  })
  .strict()
  .refine(({ lines }) => new Set(lines.map((l) => l.variantId)).size === lines.length, {
    path: ['lines'],
  });
export type PurchaseCreate = z.infer<typeof PurchaseCreateSchema>;

/* ---------- Pedidos ---------- */

export const SHOP_ORDER_STATUSES = [
  'preparando',
  'enviado',
  'entregado',
  'cancelado',
  'devolucion',
  'devuelto',
] as const;
export const ShopOrderStatusSchema = z.enum(SHOP_ORDER_STATUSES);
export type ShopOrderStatus = z.infer<typeof ShopOrderStatusSchema>;

/** Días para enviar un pedido: pasados, se cancela solo y se devuelve el dinero. */
export const SHIP_LIMIT_DAYS = 7;
/** Días desde el envío en los que se da por entregado si nadie dice nada. */
export const AUTO_DELIVERY_DAYS = 10;
/** Días desde la entrega para devolver sin dar motivos (desistimiento, CUM-09). */
export const RETURN_DAYS = 14;
/** Días que tiene la tienda para confirmar que ha recibido una devolución antes de darla por buena. */
export const RETURN_LIMIT_DAYS = 14;

export const TRACKING_MAX = 60;
export const ShipmentSchema = z.object({ tracking: z.string().trim().max(TRACKING_MAX) }).strict();
export type Shipment = z.infer<typeof ShipmentSchema>;
export const RETURN_TEXT_MAX = 300;
export const ReturnRequestSchema = z
  .object({ text: z.string().trim().max(RETURN_TEXT_MAX) })
  .strict();
export type ReturnRequest = z.infer<typeof ReturnRequestSchema>;

export const ShopOrderItemSchema = z
  .object({
    productId: IdSchema,
    name: z.string(),
    variantName: z.string(),
    photoId: IdSchema,
    quantity: z.number().int(),
    unitPriceCents: z.number().int(),
  })
  .strict();
export type ShopOrderItem = z.infer<typeof ShopOrderItemSchema>;

const orderFields = {
  id: IdSchema,
  status: ShopOrderStatusSchema,
  items: z.array(ShopOrderItemSchema),
  recipient: z.string(),
  address: z.string(),
  subtotalCents: z.number().int(),
  shippingCents: z.number().int(),
  totalCents: z.number().int(),
  /** Código de seguimiento que puso la tienda; vacío si no hay. */
  tracking: z.string(),
  createdAt: IsoDateTimeSchema,
};

export const ShopOrderSchema = z
  .object({
    ...orderFields,
    shopId: IdSchema,
    shopName: z.string(),
    /** Antes de esta fecha tiene que salir; después se cancela solo. */
    shipBy: IsoDateTimeSchema,
    /** Hasta cuándo se puede devolver; nulo si aún no ha llegado o ya no se puede. */
    returnUntil: IsoDateTimeSchema.nullable(),
    refundedCents: z.number().int(),
  })
  .strict();
export type ShopOrder = z.infer<typeof ShopOrderSchema>;
export const ShopOrdersSchema = z.object({ orders: z.array(ShopOrderSchema) }).strict();
export type ShopOrders = z.infer<typeof ShopOrdersSchema>;

/* ---------- Vender ---------- */

/** Comisión de LUMEN sobre los productos vendidos, en tanto por ciento. */
export const SHOP_COMMISSION_PERCENT = 10;
/** Comisión añadida cuando la venta sale de un anuncio (EMP-06). */
export const AD_COMMISSION_PERCENT = 5;

export const ShopInputSchema = z
  .object({
    name: visibleText(40, 2),
    description: z.string().trim().max(300),
    shippingCents: z.number().int().min(0).max(SHOP_SHIPPING_MAX_CENTS),
    dispatchDays: z.number().int().min(1).max(5),
  })
  .strict();
export type ShopInput = z.infer<typeof ShopInputSchema>;

export const ProductInputSchema = z
  .object({
    name: visibleText(PRODUCT_NAME_MAX, 2),
    description: z.string().trim().max(PRODUCT_TEXT_MAX),
    category: ShopCategorySchema,
    priceCents: z.number().int().min(PRODUCT_PRICE_MIN_CENTS).max(PRODUCT_PRICE_MAX_CENTS),
    photoIds: z.array(IdSchema).min(1).max(PRODUCT_PHOTOS_MAX),
    variants: z
      .array(
        z
          .object({
            /** La opción que ya existía; sin él, es nueva. */
            id: IdSchema.optional(),
            name: z.string().trim().max(30),
            stock: z.number().int().min(0).max(PRODUCT_STOCK_MAX),
          })
          .strict(),
      )
      .min(1)
      .max(PRODUCT_VARIANTS_MAX),
  })
  .strict()
  // Con varias opciones, cada una con su nombre y sin repetir.
  .refine(
    ({ variants }) =>
      variants.length === 1 ||
      (variants.every((v) => v.name) &&
        new Set(variants.map((v) => v.name.toLowerCase())).size === variants.length),
    { path: ['variants'] },
  );
export type ProductInput = z.infer<typeof ProductInputSchema>;

export const ProductActiveSchema = z.object({ active: z.boolean() }).strict();
export type ProductActive = z.infer<typeof ProductActiveSchema>;
export const ProductPhotoSchema = z.object({ id: IdSchema }).strict();
export type ProductPhoto = z.infer<typeof ProductPhotoSchema>;

export const OwnProductSchema = z
  .object({
    id: IdSchema,
    name: z.string(),
    description: z.string(),
    category: ShopCategorySchema,
    priceCents: z.number().int(),
    photoIds: z.array(IdSchema),
    variants: z.array(ProductVariantSchema),
    sold: z.number().int(),
    active: z.boolean(),
    /** Retirado por moderación: no se ve aunque esté activo. */
    removed: z.boolean(),
  })
  .strict();
export type OwnProduct = z.infer<typeof OwnProductSchema>;

/** Un pedido visto por quien vende: a dónde enviarlo, solo mientras hace falta. */
export const SellerOrderSchema = z
  .object({
    ...orderFields,
    /** Lo que recibe la tienda, ya sin las comisiones. */
    netCents: z.number().int(),
    /** La parte de comisión por venir de un anuncio. */
    adCommissionCents: z.number().int(),
    shipBy: IsoDateTimeSchema,
    returnText: z.string(),
    paid: z.boolean(),
  })
  .strict();
export type SellerOrder = z.infer<typeof SellerOrderSchema>;

export const SellerPanelSchema = z
  .object({
    /** Nula si aún no ha abierto su tienda. */
    shop: ShopSchema.nullable(),
    /** Pedidos que esperan algo de la tienda: enviarlos o confirmar una devolución. */
    pending: z.number().int(),
    /** Vendido que aún no se ha ingresado y lo ya ingresado, sin comisiones. */
    toCollectCents: z.number().int(),
    collectedCents: z.number().int(),
    orders: z.array(SellerOrderSchema),
    products: z.array(OwnProductSchema),
  })
  .strict();
export type SellerPanel = z.infer<typeof SellerPanelSchema>;

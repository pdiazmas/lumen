import { z } from 'zod';
import { CentsSchema, IdempotencyKeySchema } from './banco';
import { BusinessInputSchema, BusinessSchema } from './business';
import { CLAIM_ANSWER_MAX, claimHistory } from './comida';
import type { Pillar } from './pillars';
import {
  IdSchema,
  IsoDateTimeSchema,
  RatingSummarySchema,
  StarsSchema,
  optionalText,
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
    /** Lo que cuesta enviarlo, para ver el precio entero antes de abrir la ficha. */
    shippingCents: z.number().int().default(0),
    /** Unidades vendidas sin contar lo cancelado ni lo devuelto. */
    sold: z.number().int(),
    rating: RatingSummarySchema.nullable(),
    saved: z.boolean(),
    /** No se puede comprar ahora: sin unidades o con la tienda de vacaciones. */
    soldOut: z.boolean(),
    paused: z.boolean().default(false),
  })
  .strict();
export type ProductCard = z.infer<typeof ProductCardSchema>;

export const PRODUCT_SORTS = ['recomendado', 'nuevo', 'barato', 'caro'] as const;
export const ProductSortSchema = z.enum(PRODUCT_SORTS);
export type ProductSort = z.infer<typeof ProductSortSchema>;
export const PRODUCTS_PAGE = 20;
export const PRODUCT_PAGES_MAX = 50;

/** La primera página se ordenó sin gustos: que los de después no la desordenen. */
export const NO_TASTE = '-';
export const ProductQuerySchema = z
  .object({
    q: z.string().trim().max(40).optional(),
    category: ShopCategorySchema.optional(),
    shopId: IdSchema.optional(),
    /** Solo los guardados. */
    saved: z.literal('1').optional(),
    /** Solo con envío gratis. */
    freeShipping: z.literal('1').optional(),
    maxPriceCents: z.coerce.number().int().min(1).max(PRODUCT_PRICE_MAX_CENTS).optional(),
    sort: ProductSortSchema.default('recomendado'),
    /** Los gustos con los que se ordenó la primera página, para que las siguientes sigan igual. */
    taste: z
      .string()
      .transform((list) => (list === NO_TASTE ? [] : list.split(',')))
      .pipe(z.array(ShopCategorySchema).max(SHOP_CATEGORIES.length))
      .optional(),
    page: z.coerce.number().int().min(0).max(PRODUCT_PAGES_MAX).default(0),
  })
  .strict();
export type ProductQuery = z.infer<typeof ProductQuerySchema>;
export const ProductListSchema = z
  .object({
    products: z.array(ProductCardSchema),
    nextPage: z.number().int().nullable(),
    taste: z.array(ShopCategorySchema).default([]),
  })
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
    /** Está de vacaciones: no vende nada, y sus pedidos siguen su curso. */
    paused: z.boolean().default(false),
    /**
     * De cada cien pedidos recientes, los que la tienda no envió o no llegaron. Solo en su página y en
     * las fichas, y con bastantes pedidos para que diga algo.
     */
    problemPercent: z.number().int().nullable().default(null),
    /** La nota media de sus productos y lo que ha vendido, solo en su página. */
    rating: RatingSummarySchema.nullable().optional(),
    sold: z.number().int().optional(),
  })
  .strict();
/** Pedidos desde los que se dice qué parte acaba mal, y de cuántos días se cuentan. */
export const SHOP_PROBLEMS_MIN_ORDERS = 10;
export const SHOP_PROBLEMS_DAYS = 90;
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
  .object({ stars: StarsSchema, text: optionalText(PRODUCT_REVIEW_MAX) })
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
          /** Lo devolvió después: se lee, pero no cuenta en la nota. */
          returned: z.boolean().default(false),
          updatedAt: IsoDateTimeSchema,
        })
        .strict(),
    ),
    canReview: z.boolean(),
    /** Cuántas cuentan en la nota con cada número de estrellas, de una a cinco. */
    counts: z.array(z.number().int()).default([]),
    nextPage: z.number().int().nullable().default(null),
  })
  .strict();
export type ProductReviews = z.infer<typeof ProductReviewsSchema>;

export const REVIEWS_PAGE = 20;
export const ProductReviewQuerySchema = z
  .object({
    page: z.coerce.number().int().min(0).max(500).default(0),
    /** Solo las de ese número de estrellas. */
    stars: z.coerce.number().int().min(1).max(5).optional(),
  })
  .strict();
export type ProductReviewQuery = z.infer<typeof ProductReviewQuerySchema>;

export const PRODUCT_REPORT_REASONS = [
  'fraude',
  'acoso',
  'ilegal',
  'suplantacion',
  'sexual',
  'otro',
] as const;
/** Denuncia de un producto, de una opinión o de una tienda entera. */
export const ProductReportSchema = z
  .object({ reason: z.enum(PRODUCT_REPORT_REASONS), text: optionalText(300) })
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
    /** Lo mandan las versiones antiguas; el anuncio de cada venta lo busca el servidor (EMP-06). */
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

/**
 * Sin Banco, la Tienda cobra con tarjeta en la página de un proveedor autorizado (D-297): el dinero de
 * quien vende no pasa por LUMEN.
 */
export const paysByCard = (pillars: readonly Pillar[]): boolean => !pillars.includes('banco');

/** De la página del proveedor se vuelve a una pantalla de LUMEN, en la app o en el navegador. */
export const ProviderReturnSchema = z
  .object({
    path: z
      .string()
      .max(200)
      .regex(/^\/[a-z][\w\-/?=&]*$/i),
    app: z.boolean(),
  })
  .strict();
export type ProviderReturn = z.infer<typeof ProviderReturnSchema>;

/** Antes de comprar: la tarjeta se autoriza por lo mismo y con la misma clave que llevará la compra. */
export const CardSessionCreateSchema = z
  .object({
    amountCents: CentsSchema,
    idempotencyKey: IdempotencyKeySchema,
    back: ProviderReturnSchema,
  })
  .strict();
export type CardSessionCreate = z.infer<typeof CardSessionCreateSchema>;
/** La página del proveedor; nula si no hay nada que hacer en ella: ya está autorizado o es simulado. */
export const ProviderPageSchema = z.object({ url: z.url().nullable() }).strict();
export type ProviderPage = z.infer<typeof ProviderPageSchema>;

/** La página donde quien vende dice quién es y en qué cuenta cobra. */
export const PayoutSetupCreateSchema = z.object({ back: ProviderReturnSchema }).strict();
export type PayoutSetupCreate = z.infer<typeof PayoutSetupCreateSchema>;

/* ---------- Pedidos ---------- */

export const SHOP_ORDER_STATUSES = [
  'preparando',
  'enviado',
  'entregado',
  'cancelado',
  'incidencia',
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
/** Días para mandar de vuelta lo que se pidió devolver: sin enviarlo, la devolución caduca. */
export const RETURN_SEND_DAYS = 14;
/** Días que tiene la tienda para confirmar que ha recibido una devolución antes de darla por buena. */
export const RETURN_LIMIT_DAYS = 14;
/** Días que tiene la tienda para decir a dónde se le devuelve; sin dirección, se devuelve el dinero. */
export const RETURN_ADDRESS_DAYS = 7;
/** Días desde el envío para poder decir «No me ha llegado»: antes, lo normal es que esté de camino. */
export const CLAIM_AFTER_DAYS = 5;
/** Días que tiene la tienda para contestar a «No me ha llegado» antes de que se devuelva el dinero. */
export const CLAIM_LIMIT_DAYS = 7;
/**
 * Devoluciones que da el silencio de la tienda a una misma persona en `SILENT_REFUND_DAYS` días. Las
 * siguientes las mira el equipo: reclamar siempre no puede salir gratis.
 */
export const SILENT_REFUNDS_MAX = 3;
export const SILENT_REFUND_DAYS = 30;

/** Días antes de que venza una devolución sin mandar en los que se recuerda. */
export const RETURN_REMIND_DAYS = 3;
/** Días que se espera a ingresar a la tienda después de darle la razón, por si hay que corregirlo. */
export const UPHELD_HOLD_DAYS = 7;
/** Días que se avisa de que un producto comprado se ha retirado (DSA art. 32: seis meses). */
export const RECALL_DAYS = 183;

/** Quién cerró un pedido sin servirlo: una de las partes, el plazo para enviarlo o moderación. */
export const ORDER_CANCELLERS = ['comprador', 'tienda', 'plazo', 'lumen'] as const;
export const OrderCancellerSchema = z.enum(ORDER_CANCELLERS);
export type OrderCanceller = z.infer<typeof OrderCancellerSchema>;
/** Quién dio por buena una devolución: la tienda, su silencio o el equipo de LUMEN. */
export const ORDER_REFUNDERS = ['tienda', 'plazo', 'lumen'] as const;
export const OrderRefunderSchema = z.enum(ORDER_REFUNDERS);
export type OrderRefunder = z.infer<typeof OrderRefunderSchema>;

export const TRACKING_MAX = 60;
export const ShipmentSchema = z.object({ tracking: optionalText(TRACKING_MAX) }).strict();
export type Shipment = z.infer<typeof ShipmentSchema>;
export const RETURN_TEXT_MAX = 300;
/** Fotos de cómo llegó, o de lo que se devuelve: las ven la tienda y, si decide, el equipo. */
export const CLAIM_PHOTOS_MAX = 4;
export const ReturnRequestSchema = z
  .object({
    text: optionalText(RETURN_TEXT_MAX),
    photoIds: z.array(IdSchema).max(CLAIM_PHOTOS_MAX).default([]),
  })
  .strict();
export type ReturnRequest = z.infer<typeof ReturnRequestSchema>;
/** La tienda no está de acuerdo con una reclamación o una devolución: explica por qué. */
export const OrderDisputeSchema = z.object({ text: visibleText(RETURN_TEXT_MAX, 5) }).strict();
export type OrderDispute = z.infer<typeof OrderDisputeSchema>;

export const ShopOrderItemSchema = z
  .object({
    productId: IdSchema,
    /** Como todo lo que aquí tiene un valor por defecto: la primera app no lo conoce y no lo recibe. */
    variantId: IdSchema.optional(),
    name: z.string(),
    variantName: z.string(),
    photoId: IdSchema,
    quantity: z.number().int(),
    unitPriceCents: z.number().int(),
    /** Quien lo compró ya ha dejado su opinión. */
    reviewed: z.boolean().default(false),
    /** LUMEN lo retiró: después de enviarse (DSA art. 32) o antes, y por eso se canceló. */
    recalled: z.boolean().default(false),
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
  shippedAt: IsoDateTimeSchema.nullable().default(null),
  /** Cuándo llegó, lo dijera quien compró o se diera por hecho. */
  deliveredAt: IsoDateTimeSchema.nullable().default(null),
  cancelledBy: OrderCancellerSchema.nullable().default(null),
  returnedBy: OrderRefunderSchema.nullable().default(null),
  /** Lo que contó quien compró al reclamar o al devolver. */
  claimText: z.string().default(''),
  returnText: z.string().default(''),
  /** Las fotos que puso al contarlo. */
  claimPhotoIds: z.array(IdSchema).default([]),
  /** Cuándo mandó de vuelta lo devuelto, y su seguimiento. */
  returnSentAt: IsoDateTimeSchema.nullable().default(null),
  returnTracking: z.string().default(''),
  /** Por qué la tienda no está de acuerdo; con texto, lo decide el equipo de LUMEN. */
  disputeText: z.string().default(''),
  /** LUMEN dio la razón a la tienda: ya no se devuelve. */
  upheld: z.boolean().default(false),
  /** LUMEN ya ha decidido un desacuerdo de este pedido, y qué dijo a las dos partes. */
  decided: z.boolean().default(false),
  decisionText: z.string().default(''),
  /** Pidió devolverlo y no lo mandó a tiempo: la devolución se cerró. */
  returnLapsed: z.boolean().default(false),
  /** El último día en que la tienda dijo que saldría; nulo en los pedidos de antes de guardarlo. */
  promisedBy: IsoDateTimeSchema.nullable().default(null),
  /** Hasta cuándo dura el paso de ahora; nulo si no hay plazo o lo decide LUMEN. */
  deadline: IsoDateTimeSchema.nullable().default(null),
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
    /** Se puede decir «No me ha llegado». */
    canClaim: z.boolean().default(false),
    /** De camino: desde cuándo se podrá decir. */
    claimFrom: IsoDateTimeSchema.nullable().default(null),
    /** Hasta cuándo puede pedir que LUMEN lo mire otra vez; nulo si no hay nada que mirar. */
    reviewUntil: IsoDateTimeSchema.nullable().default(null),
    /** A dónde se manda la devolución, solo mientras hace falta. */
    returnAddress: z.string().default(''),
    refundedCents: z.number().int(),
  })
  .strict();
export type ShopOrder = z.infer<typeof ShopOrderSchema>;
export const ShopOrdersSchema = z.object({ orders: z.array(ShopOrderSchema) }).strict();
export type ShopOrders = z.infer<typeof ShopOrdersSchema>;
export const ORDERS_PAGE = 20;
export const OrderPageQuerySchema = z
  .object({ page: z.coerce.number().int().min(0).max(500).default(0) })
  .strict();
export type OrderPageQuery = z.infer<typeof OrderPageQuerySchema>;
/** Las ventas: todas o solo las que esperan algo de la tienda, lo que vence antes primero. */
export const SalesQuerySchema = OrderPageQuerySchema.extend({
  waiting: z.literal('1').optional(),
}).strict();
export type SalesQuery = z.infer<typeof SalesQuerySchema>;
export const ShopOrderPageSchema = z
  .object({ orders: z.array(ShopOrderSchema), nextPage: z.number().int().nullable().default(null) })
  .strict();
export type ShopOrderPage = z.infer<typeof ShopOrderPageSchema>;

/* ---------- Vender ---------- */

/** Comisión de LUMEN sobre los productos vendidos, en tanto por ciento. */
export const SHOP_COMMISSION_PERCENT = 10;
/** Comisión añadida cuando la venta sale de un anuncio (EMP-06). */
export const AD_COMMISSION_PERCENT = 5;

/** Un nombre de tienda solo lleva letras latinas: las de otros alfabetos imitan nombres ajenos. */
export const isLatinName = (name: string) => /^[\p{Script=Latin}\p{M}\P{L}]*$/u.test(name);
/** Las latinas y los números que se confunden con las de «LUMEN». */
const LOOKALIKES: Record<string, string> = {
  '1': 'l',
  i: 'l',
  '|': 'l',
  '3': 'e',
  ʟ: 'l',
  ᴜ: 'u',
  ᴍ: 'm',
  ᴇ: 'e',
  ɴ: 'n',
};
/** Un nombre que haría pasar la tienda por la propia LUMEN; «Volumen» sí se puede. */
export function isReservedShopName(name: string): boolean {
  const words = [...name.normalize('NFKD').toLowerCase()]
    .map((letter) => LOOKALIKES[letter] ?? letter)
    .join('')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z]+/);
  return !isLatinName(name) || words.includes('lumen') || words.join('').startsWith('lumen');
}

export const ShopInputSchema = z
  .object({
    name: visibleText(40, 2).refine((name) => !isReservedShopName(name)),
    description: optionalText(300),
    /** A dónde se mandan las devoluciones: solo la ve quien devuelve. */
    returnAddress: optionalText(SHIPPING_ADDRESS_MAX).default(''),
    shippingCents: z.number().int().min(0).max(SHOP_SHIPPING_MAX_CENTS),
    dispatchDays: z.number().int().min(1).max(5),
    /** Quién vende (NUC-06). Hace falta para abrir; sin él, al cambiar lo demás se queda el que había. */
    business: BusinessInputSchema.optional(),
  })
  .strict();
export type ShopInput = z.infer<typeof ShopInputSchema>;
/** Solo la dirección de las devoluciones: se puede poner también cuando ya no se puede vender. */
export const ReturnAddressSchema = z
  .object({ returnAddress: visibleText(SHIPPING_ADDRESS_MAX, 5) })
  .strict();
export type ReturnAddress = z.infer<typeof ReturnAddressSchema>;
export const ShopPauseSchema = z.object({ paused: z.boolean() }).strict();
export type ShopPause = z.infer<typeof ShopPauseSchema>;

export const ProductInputSchema = z
  .object({
    name: visibleText(PRODUCT_NAME_MAX, 2),
    description: optionalText(PRODUCT_TEXT_MAX),
    category: ShopCategorySchema,
    priceCents: z.number().int().min(PRODUCT_PRICE_MIN_CENTS).max(PRODUCT_PRICE_MAX_CENTS),
    photoIds: z.array(IdSchema).min(1).max(PRODUCT_PHOTOS_MAX),
    variants: z
      .array(
        z
          .object({
            /** La opción que ya existía; sin él, es nueva. */
            id: IdSchema.optional(),
            name: optionalText(30),
            stock: z.number().int().min(0).max(PRODUCT_STOCK_MAX),
            /** Las que se veían al abrir el formulario: se aplica la diferencia y no se pisan ventas. */
            seenStock: z.number().int().min(0).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(PRODUCT_VARIANTS_MAX),
    /** Una por cada vez que se guarda: repetir un envío que se cortó no suma existencias otra vez. */
    saveKey: IdempotencyKeySchema.optional(),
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

/** Las que esperan algo que lleva el panel; las demás, en su lista. */
export const PANEL_WAITING = 10;

/** Un pedido visto por quien vende: a dónde enviarlo, solo mientras hace falta. */
export const SellerOrderSchema = z
  .object({
    ...orderFields,
    /** Lo que recibe la tienda, ya sin las comisiones. */
    netCents: z.number().int(),
    /** La parte de comisión por venir de un anuncio. */
    adCommissionCents: z.number().int(),
    shipBy: IsoDateTimeSchema,
    /** Cuándo se ingresa, si no hay devolución; nulo si aún no se sabe o ya no se cobra. */
    payAt: IsoDateTimeSchema.nullable().default(null),
    paid: z.boolean(),
    /** Espera algo de la tienda: enviarlo, contestar, decir a dónde se devuelve o confirmar que llegó. */
    waiting: z.boolean().default(false),
  })
  .strict();
export type SellerOrder = z.infer<typeof SellerOrderSchema>;

export const SellerOrderPageSchema = z
  .object({ orders: z.array(SellerOrderSchema), nextPage: z.number().int().nullable() })
  .strict();
export type SellerOrderPage = z.infer<typeof SellerOrderPageSchema>;

/** Lo que falta para poder vender: identidad verificada (NUC-06) y dónde cobrar: cuenta de Banco o, sin él, datos de cobro. */
export const SELLER_NEEDS = ['identidad', 'cuenta'] as const;
export const SellerNeedSchema = z.enum(SELLER_NEEDS);
export type SellerNeed = z.infer<typeof SellerNeedSchema>;

export const SellerPanelSchema = z
  .object({
    /** Nula si aún no ha abierto su tienda. */
    shop: ShopSchema.nullable(),
    returnAddress: z.string().default(''),
    /** Lo que ha dicho de su negocio; no viene si aún no lo ha puesto. */
    business: BusinessSchema.optional(),
    /** La ha retirado moderación: nadie la ve. */
    shopRemoved: z.boolean().default(false),
    needs: SellerNeedSchema.nullable().default(null),
    /** Pedidos que esperan algo de la tienda: enviarlos, contestar o confirmar una devolución. */
    pending: z.number().int(),
    /** Vendido que aún no se ha ingresado y lo ya ingresado, sin comisiones. */
    toCollectCents: z.number().int(),
    collectedCents: z.number().int(),
    orders: z.array(SellerOrderSchema),
    products: z.array(OwnProductSchema),
  })
  .strict();
export type SellerPanel = z.infer<typeof SellerPanelSchema>;

/* ---------- Soporte ---------- */

/** Un pedido de la Tienda como lo ve el equipo: lo que ha pasado y qué dice cada parte, sin a dónde va. */
export const StaffShopOrderSchema = z
  .object({
    orderId: IdSchema,
    status: ShopOrderStatusSchema,
    shopName: z.string(),
    /** Los nombres de usuario de las dos partes; nulos si ya no tienen cuenta. */
    buyer: z.string().nullable(),
    seller: z.string().nullable(),
    items: z.array(z.object({ name: z.string(), quantity: z.number().int() }).strict()),
    totalCents: z.number().int(),
    /** Qué se reclamó; nulo si nadie ha pedido nada. */
    kind: z.enum(['incidencia', 'devolucion']).nullable(),
    buyerText: z.string(),
    buyerPhotoIds: z.array(IdSchema),
    /** Vacío si la tienda no contestó. */
    shopText: z.string(),
    tracking: z.string(),
    returnTracking: z.string(),
    /** Pedidos y problemas de los últimos `CLAIM_HISTORY_DAYS`, de quien compró y de la tienda. */
    customerHistory: claimHistory,
    shopHistory: claimHistory,
    createdAt: IsoDateTimeSchema,
    shippedAt: IsoDateTimeSchema.nullable(),
    deliveredAt: IsoDateTimeSchema.nullable(),
    /** Nadie ha dicho que llegó: se dio por entregado al pasar el plazo. */
    deliveryAssumed: z.boolean(),
    claimedAt: IsoDateTimeSchema.nullable(),
    returnAskedAt: IsoDateTimeSchema.nullable(),
    returnSentAt: IsoDateTimeSchema.nullable(),
    disputedAt: IsoDateTimeSchema.nullable(),
    /** Cuándo y por qué decidió el equipo. */
    decidedAt: IsoDateTimeSchema.nullable(),
    decisionText: z.string(),
    /** La devolución caducó sin constar enviada: si sí se mandó, se puede pasar a revisión. */
    canReview: z.boolean(),
    /** Se decidió a favor de la tienda y aún se puede corregir. */
    canReopen: z.boolean(),
  })
  .strict();
export type StaffShopOrder = z.infer<typeof StaffShopOrderSchema>;

/** El número de pedido que ven las dos partes: el final de su identificador. */
export const SHOP_ORDER_NUMBER_LENGTH = 8;
export const shopOrderNumber = (id: string) => id.slice(-SHOP_ORDER_NUMBER_LENGTH).toUpperCase();
export const ShopOrderNumberSchema = z
  .object({
    n: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{8}$/),
  })
  .strict();
export type ShopOrderNumber = z.infer<typeof ShopOrderNumberSchema>;

/** Lo que decide el equipo entre comprador y tienda: las dos partes leen por qué. */
export const StaffShopAnswerSchema = z
  .object({ refund: z.boolean(), answer: visibleText(CLAIM_ANSWER_MAX, 10) })
  .strict();
export type StaffShopAnswer = z.infer<typeof StaffShopAnswerSchema>;

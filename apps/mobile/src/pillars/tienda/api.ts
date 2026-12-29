import {
  CartItemsSchema,
  NO_TASTE,
  OwnProductSchema,
  ProviderPageSchema,
  PlacedPurchaseSchema,
  ProductListSchema,
  ProductPhotoSchema,
  ProductReviewsSchema,
  ProductSchema,
  SellerPanelSchema,
  SellerOrderPageSchema,
  SellerOrderSchema,
  SellerIdentitySchema,
  ShopOrderPageSchema,
  ShopOrderSchema,
  ShopOrdersSchema,
  ShopSchema,
  type CardSessionCreate,
  type OrderDispute,
  type ProductInput,
  type ProductQuery,
  type ProductReport,
  type ProductReviewInput,
  type ProductReviewQuery,
  type ProviderReturn,
  type PurchaseCreate,
  type ReturnRequest,
  type ShopInput,
} from '@lumen/contracts';
import { API_URL } from '@/api/client';
import { toQuery } from '@/api/query';
import { authedRequest } from '@/state/session';

const BASE = '/v1/tienda';
const at = (path: string, id: string, action = '') =>
  `${BASE}/${path}/${encodeURIComponent(id)}${action}`;

/** Foto de un producto; se pide con la sesión en la cabecera. */
export const productPhotoUrl = (id: string) => `${API_URL}${at('media', id)}`;
/** La misma foto en pequeño, para cuadrículas y filas. */
export const productThumbUrl = (id: string) => `${productPhotoUrl(id)}?v=pequena`;

/** Un paso de un pedido propio: el servidor contesta con el pedido ya cambiado. */
const step = (id: string, action: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST') =>
  authedRequest(at('orders', id, action), { method, body, schema: ShopOrderSchema });
/** Lo mismo desde el lado de quien vende, sin respuesta. */
const sellerStep = (id: string, action: string, body?: unknown) =>
  authedRequest(at('seller/orders', id, action), { method: 'POST', body });

/** Lo que se puede denunciar en la Tienda, con el nombre de su ruta. */
export type ReportedInShop = 'products' | 'reviews' | 'shops';

/** Productos, opiniones, compras y pedidos de quien compra. */
export const tiendaApi = {
  products: ({ taste, ...query }: Partial<ProductQuery>) =>
    authedRequest(
      `${BASE}/products${toQuery({ ...query, taste: taste && (taste.join() || NO_TASTE) })}`,
      { schema: ProductListSchema },
    ),
  product: (id: string) => authedRequest(at('products', id), { schema: ProductSchema }),
  setSaved: (id: string, saved: boolean) =>
    authedRequest(at('products', id, '/favorite'), { method: saved ? 'PUT' : 'DELETE' }),
  reviews: (id: string, query: Partial<ProductReviewQuery> = {}) =>
    authedRequest(at('products', id, `/reviews${toQuery(query)}`), {
      schema: ProductReviewsSchema,
    }),
  review: (id: string, body: ProductReviewInput) =>
    authedRequest(at('products', id, '/review'), {
      method: 'PUT',
      body,
      schema: ProductReviewsSchema,
    }),
  removeReview: (id: string) =>
    authedRequest(at('products', id, '/review'), {
      method: 'DELETE',
      schema: ProductReviewsSchema,
    }),
  report: (kind: ReportedInShop, id: string, body: ProductReport) =>
    authedRequest(at(kind, id, '/report'), { method: 'POST', body }),
  shop: (id: string) => authedRequest(at('shops', id), { schema: ShopSchema }),
  /** Quién hay detrás de una tienda. */
  seller: (id: string) =>
    authedRequest(at('shops', id, '/business'), { schema: SellerIdentitySchema }),
  cart: (variantIds: string[]) =>
    authedRequest(`${BASE}/cart`, {
      method: 'POST',
      body: { variantIds },
      schema: CartItemsSchema,
    }),
  /** La página donde autorizar la tarjeta antes de comprar; ninguna si ya lo está. */
  openCard: (body: CardSessionCreate) =>
    authedRequest(`${BASE}/card-sessions`, { method: 'POST', body, schema: ProviderPageSchema }),
  buy: (body: PurchaseCreate) =>
    authedRequest(`${BASE}/purchases`, { method: 'POST', body, schema: ShopOrdersSchema }),
  placed: (key: string) => authedRequest(at('purchases', key), { schema: PlacedPurchaseSchema }),
  orders: (page = 0) =>
    authedRequest(`${BASE}/orders${toQuery({ page })}`, { schema: ShopOrderPageSchema }),
  order: (id: string) => authedRequest(at('orders', id), { schema: ShopOrderSchema }),
  cancel: (id: string) => step(id, '/cancellation'),
  receive: (id: string) => step(id, '/reception'),
  claim: (id: string, body: ReturnRequest) => step(id, '/claim', body),
  askReturn: (id: string, body: ReturnRequest) => step(id, '/return', body),
  /** Una foto para una reclamación o una devolución. */
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/media/photo`, { method: 'PUT', raw, schema: ProductPhotoSchema }),
  sendReturn: (id: string, tracking: string) => step(id, '/return/shipment', { tracking }),
  keep: (id: string) => step(id, '/return', undefined, 'DELETE'),
};

/** Lo que hace quien vende: su tienda, sus productos y sus pedidos. */
export const sellerApi = {
  panel: () => authedRequest(`${BASE}/seller`, { schema: SellerPanelSchema }),
  /** La página donde decir quién es y en qué cuenta cobra. */
  setUpPayouts: (back: ProviderReturn) =>
    authedRequest(`${BASE}/seller/payout-setup`, {
      method: 'POST',
      body: { back },
      schema: ProviderPageSchema,
    }),
  saveShop: (body: ShopInput) =>
    authedRequest(`${BASE}/seller/shop`, { method: 'PUT', body, schema: ShopSchema }),
  /** Solo la dirección de las devoluciones, también cuando ya no se puede vender. */
  saveReturnAddress: (returnAddress: string) =>
    authedRequest(`${BASE}/seller/return-address`, { method: 'PUT', body: { returnAddress } }),
  pause: (paused: boolean) =>
    authedRequest(`${BASE}/seller/pause`, { method: 'PUT', body: { paused } }),
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/seller/media/photo`, { method: 'PUT', raw, schema: ProductPhotoSchema }),
  /** Todas las ventas o solo las que esperan algo de la tienda. */
  sales: (page: number, waiting?: '1') =>
    authedRequest(`${BASE}/seller/orders${toQuery({ page, waiting })}`, {
      schema: SellerOrderPageSchema,
    }),
  sale: (id: string) => authedRequest(at('seller/orders', id), { schema: SellerOrderSchema }),
  product: (id: string) => authedRequest(at('seller/products', id), { schema: OwnProductSchema }),
  /** Crea o cambia: el identificador lo pone el móvil, y repetir un envío cortado no duplica nada. */
  saveProduct: (id: string, body: ProductInput) =>
    authedRequest(at('seller/products', id), { method: 'PUT', body }),
  setActive: (id: string, active: boolean) =>
    authedRequest(at('seller/products', id, '/active'), { method: 'PUT', body: { active } }),
  ship: (id: string, tracking: string) => sellerStep(id, '/shipment', { tracking }),
  reject: (id: string) => sellerStep(id, '/rejection'),
  /** Confirma una devolución recibida o acepta que un pedido no llegó: devuelve el dinero. */
  refund: (id: string) => sellerStep(id, '/return'),
  dispute: (id: string, body: OrderDispute) => sellerStep(id, '/dispute', body),
};

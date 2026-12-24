import {
  CartItemsSchema,
  ProductListSchema,
  ProductPhotoSchema,
  ProductReviewsSchema,
  ProductSchema,
  SellerPanelSchema,
  SellerOrderPageSchema,
  ShopOrderPageSchema,
  ShopOrderSchema,
  ShopOrdersSchema,
  ShopSchema,
  type OrderDispute,
  type ProductInput,
  type ProductQuery,
  type ProductReport,
  type ProductReviewInput,
  type PurchaseCreate,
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
  products: (query: Partial<ProductQuery>) =>
    authedRequest(`${BASE}/products${toQuery(query)}`, { schema: ProductListSchema }),
  product: (id: string) => authedRequest(at('products', id), { schema: ProductSchema }),
  setSaved: (id: string, saved: boolean) =>
    authedRequest(at('products', id, '/favorite'), { method: saved ? 'PUT' : 'DELETE' }),
  reviews: (id: string) =>
    authedRequest(at('products', id, '/reviews'), { schema: ProductReviewsSchema }),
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
  cart: (variantIds: string[]) =>
    authedRequest(`${BASE}/cart`, {
      method: 'POST',
      body: { variantIds },
      schema: CartItemsSchema,
    }),
  buy: (body: PurchaseCreate) =>
    authedRequest(`${BASE}/purchases`, { method: 'POST', body, schema: ShopOrdersSchema }),
  /** Los pedidos de una compra cuya respuesta se perdió; NOT_FOUND si no llegó a hacerse. */
  purchased: (key: string) => authedRequest(at('purchases', key), { schema: ShopOrdersSchema }),
  orders: (page = 0) =>
    authedRequest(`${BASE}/orders${toQuery({ page })}`, { schema: ShopOrderPageSchema }),
  order: (id: string) => authedRequest(at('orders', id), { schema: ShopOrderSchema }),
  cancel: (id: string) => step(id, '/cancellation'),
  receive: (id: string) => step(id, '/reception'),
  claim: (id: string, text: string) => step(id, '/claim', { text }),
  askReturn: (id: string, text: string) => step(id, '/return', { text }),
  sendReturn: (id: string, tracking: string) => step(id, '/return/shipment', { tracking }),
  keep: (id: string) => step(id, '/return', undefined, 'DELETE'),
};

/** Lo que hace quien vende: su tienda, sus productos y sus pedidos. */
export const sellerApi = {
  panel: () => authedRequest(`${BASE}/seller`, { schema: SellerPanelSchema }),
  saveShop: (body: ShopInput) =>
    authedRequest(`${BASE}/seller/shop`, { method: 'PUT', body, schema: ShopSchema }),
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/seller/media/photo`, { method: 'PUT', raw, schema: ProductPhotoSchema }),
  sales: (page: number) =>
    authedRequest(`${BASE}/seller/orders${toQuery({ page })}`, { schema: SellerOrderPageSchema }),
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

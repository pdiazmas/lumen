import {
  CartItemsSchema,
  PlacedPurchaseSchema,
  ProductListSchema,
  ProductPhotoSchema,
  ProductReviewsSchema,
  ProductSchema,
  SellerPanelSchema,
  ShopOrderSchema,
  ShopOrdersSchema,
  ShopSchema,
  type ProductInput,
  type ProductQuery,
  type ProductReport,
  type ProductReviewInput,
  type ReviewReport,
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
  reportReview: (id: string, body: ReviewReport) =>
    authedRequest(at('reviews', id, '/report'), { method: 'POST', body }),
  report: (id: string, body: ProductReport) =>
    authedRequest(at('products', id, '/report'), { method: 'POST', body }),
  shop: (id: string) => authedRequest(at('shops', id), { schema: ShopSchema }),
  cart: (variantIds: string[]) =>
    authedRequest(`${BASE}/cart`, {
      method: 'POST',
      body: { variantIds },
      schema: CartItemsSchema,
    }),
  buy: (body: PurchaseCreate) =>
    authedRequest(`${BASE}/purchases`, { method: 'POST', body, schema: ShopOrdersSchema }),
  placed: (key: string) => authedRequest(at('purchases', key), { schema: PlacedPurchaseSchema }),
  orders: () => authedRequest(`${BASE}/orders`, { schema: ShopOrdersSchema }),
  order: (id: string) => authedRequest(at('orders', id), { schema: ShopOrderSchema }),
  cancel: (id: string) => authedRequest(at('orders', id, '/cancellation'), { method: 'POST' }),
  receive: (id: string) => authedRequest(at('orders', id, '/reception'), { method: 'POST' }),
  askReturn: (id: string, text: string) =>
    authedRequest(at('orders', id, '/return'), { method: 'POST', body: { text } }),
};

/** Lo que hace quien vende: su tienda, sus productos y sus pedidos. */
export const sellerApi = {
  panel: () => authedRequest(`${BASE}/seller`, { schema: SellerPanelSchema }),
  saveShop: (body: ShopInput) =>
    authedRequest(`${BASE}/seller/shop`, { method: 'PUT', body, schema: ShopSchema }),
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/seller/media/photo`, { method: 'PUT', raw, schema: ProductPhotoSchema }),
  addProduct: (body: ProductInput) =>
    authedRequest(`${BASE}/seller/products`, { method: 'POST', body }),
  updateProduct: (id: string, body: ProductInput) =>
    authedRequest(at('seller/products', id), { method: 'PUT', body }),
  setActive: (id: string, active: boolean) =>
    authedRequest(at('seller/products', id, '/active'), { method: 'PUT', body: { active } }),
  ship: (id: string, tracking: string) =>
    authedRequest(at('seller/orders', id, '/shipment'), { method: 'POST', body: { tracking } }),
  reject: (id: string) => authedRequest(at('seller/orders', id, '/rejection'), { method: 'POST' }),
  acceptReturn: (id: string) =>
    authedRequest(at('seller/orders', id, '/return'), { method: 'POST' }),
};

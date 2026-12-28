import type { Product, ProductCard, SellerOrder, Shop, ShopOrder } from '@lumen/contracts';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;

export const SHOP: Shop = {
  id: id('00f01'),
  name: 'Taller Nou',
  description: 'Cerámica hecha a mano.',
  shippingCents: 350,
  dispatchDays: 2,
  mine: false,
  paused: false,
  problemPercent: null,
};
export const PRODUCT_CARD: ProductCard = {
  id: id('00f11'),
  name: 'Taza de gres',
  priceCents: 1800,
  category: 'hogar',
  photoId: id('00f21'),
  shopName: SHOP.name,
  shippingCents: SHOP.shippingCents,
  sold: 12,
  rating: { average: 4.8, count: 5 },
  saved: false,
  soldOut: false,
  paused: false,
};
export const PRODUCT: Product = {
  ...PRODUCT_CARD,
  description: 'Cocida a alta temperatura.',
  photoIds: [PRODUCT_CARD.photoId],
  variants: [
    { id: id('00f31'), name: 'Azul', stock: 3 },
    { id: id('00f32'), name: 'Blanca', stock: 0 },
  ],
  shop: SHOP,
};
/** Lo que un pedido enseña igual a quien compra y a quien vende. */
const ORDER = {
  id: id('00f41'),
  status: 'preparando' as const,
  items: [
    {
      productId: PRODUCT.id,
      variantId: PRODUCT.variants[0]!.id,
      name: PRODUCT.name,
      variantName: 'Azul',
      photoId: PRODUCT.photoId,
      quantity: 1,
      unitPriceCents: 1800,
      reviewed: false,
      recalled: false,
    },
  ],
  recipient: 'Laia Puig',
  address: 'Carrer Nou 3, 25001 Lleida',
  subtotalCents: 1800,
  shippingCents: 350,
  totalCents: 2150,
  tracking: '',
  createdAt: '2026-12-24T10:00:00.000Z',
  shippedAt: null,
  deliveredAt: null,
  cancelledBy: null,
  returnedBy: null,
  claimText: '',
  claimPhotoIds: [],
  returnText: '',
  returnSentAt: null,
  returnTracking: '',
  disputeText: '',
  upheld: false,
  decided: false,
  decisionText: '',
  returnLapsed: false,
  promisedBy: null,
  shipBy: '2026-12-31T10:00:00.000Z',
  deadline: '2026-12-31T10:00:00.000Z',
};
export const SHOP_ORDER: ShopOrder = {
  ...ORDER,
  shopId: SHOP.id,
  shopName: SHOP.name,
  returnUntil: null,
  canClaim: false,
  claimFrom: null,
  reviewUntil: null,
  returnAddress: '',
  refundedCents: 0,
};
export const SELLER_ORDER: SellerOrder = {
  ...ORDER,
  netCents: 1880,
  adCommissionCents: 90,
  payAt: null,
  paid: false,
  waiting: true,
};

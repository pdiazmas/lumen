import type { Product, ProductCard, SellerOrder, Shop, ShopOrder } from '@lumen/contracts';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;

export const SHOP: Shop = {
  id: id('00f01'),
  name: 'Taller Nou',
  description: 'Cerámica hecha a mano.',
  shippingCents: 350,
  dispatchDays: 2,
  mine: false,
};
export const PRODUCT_CARD: ProductCard = {
  id: id('00f11'),
  name: 'Taza de gres',
  priceCents: 1800,
  category: 'hogar',
  photoId: id('00f21'),
  shopName: SHOP.name,
  sold: 12,
  rating: { average: 4.8, count: 5 },
  saved: false,
  soldOut: false,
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
export const SHOP_ORDER: ShopOrder = {
  id: id('00f41'),
  status: 'preparando',
  shopId: SHOP.id,
  shopName: SHOP.name,
  items: [
    {
      productId: PRODUCT.id,
      name: PRODUCT.name,
      variantName: 'Azul',
      photoId: PRODUCT.photoId,
      quantity: 1,
      unitPriceCents: 1800,
    },
  ],
  recipient: 'Laia Puig',
  address: 'Carrer Nou 3, 25001 Lleida',
  subtotalCents: 1800,
  shippingCents: 350,
  totalCents: 2150,
  refundedCents: 0,
  tracking: '',
  shipBy: '2026-12-31T10:00:00.000Z',
  returnUntil: null,
  createdAt: '2026-12-24T10:00:00.000Z',
};
export const SELLER_ORDER: SellerOrder = {
  id: SHOP_ORDER.id,
  status: SHOP_ORDER.status,
  items: SHOP_ORDER.items,
  recipient: SHOP_ORDER.recipient,
  address: SHOP_ORDER.address,
  subtotalCents: SHOP_ORDER.subtotalCents,
  shippingCents: SHOP_ORDER.shippingCents,
  totalCents: SHOP_ORDER.totalCents,
  tracking: SHOP_ORDER.tracking,
  createdAt: SHOP_ORDER.createdAt,
  shipBy: SHOP_ORDER.shipBy,
  netCents: 1880,
  adCommissionCents: 90,
  returnText: '',
  paid: false,
};

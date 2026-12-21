import {
  AddressListSchema,
  AddressSchema,
  OrderListSchema,
  OrderSchema,
  RestaurantListSchema,
  RestaurantSchema,
  type AddressInput,
  type OrderCreate,
  type RestaurantQuery,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/comida';
const id = encodeURIComponent;

function search(query: RestaurantQuery) {
  const pairs = Object.entries(query).filter(([, value]) => value);
  return pairs.length ? `?${pairs.map(([key, value]) => `${key}=${id(value)}`).join('&')}` : '';
}

/** Restaurantes con su carta, direcciones guardadas y pedidos. */
export const comidaApi = {
  restaurants: (query: RestaurantQuery) =>
    authedRequest(`${BASE}/restaurants${search(query)}`, { schema: RestaurantListSchema }),
  restaurant: (restaurantId: string) =>
    authedRequest(`${BASE}/restaurants/${id(restaurantId)}`, { schema: RestaurantSchema }),
  addresses: () => authedRequest(`${BASE}/addresses`, { schema: AddressListSchema }),
  saveAddress: (body: AddressInput) =>
    authedRequest(`${BASE}/addresses`, { method: 'POST', body, schema: AddressSchema }),
  deleteAddress: (addressId: string) =>
    authedRequest(`${BASE}/addresses/${id(addressId)}`, { method: 'DELETE' }),
  orders: () => authedRequest(`${BASE}/orders`, { schema: OrderListSchema }),
  order: (orderId: string) =>
    authedRequest(`${BASE}/orders/${id(orderId)}`, { schema: OrderSchema }),
  createOrder: (body: OrderCreate) =>
    authedRequest(`${BASE}/orders`, { method: 'POST', body, schema: OrderSchema }),
  cancelOrder: (orderId: string) =>
    authedRequest(`${BASE}/orders/${id(orderId)}/cancellation`, {
      method: 'POST',
      schema: OrderSchema,
    }),
};

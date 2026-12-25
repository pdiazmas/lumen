import { SHIPPING_ADDRESS_MAX } from '@lumen/contracts';
import type { Shipping } from './cartStore';

const POSTCODE = /^\d{5}$/;
export const CITY_MAX = 60;
/** La calle deja sitio para «, 08001 » y la ciudad dentro del máximo de la dirección. */
export const STREET_MAX = SHIPPING_ADDRESS_MAX - CITY_MAX - ', 08001 '.length;

/** La dirección en una línea, como se imprime en el paquete. */
export const addressText = ({ street, postcode, city }: Shipping) =>
  `${street.trim()}, ${postcode.trim()} ${city.trim()}`;

/** Al revés: la del último pedido, repartida en sus campos. */
export function parseAddress(address: string): Omit<Shipping, 'recipient'> {
  const [, street, postcode, city] = /^(.+?),?\s+(\d{5})\s+(.+)$/s.exec(address) ?? [];
  return street
    ? { street, postcode: postcode!, city: city! }
    : { street: address, postcode: '', city: '' };
}

/** Los campos que faltan o están mal. */
export function shippingErrors(shipping: Shipping): Partial<Record<keyof Shipping, true>> {
  return {
    ...(shipping.recipient.trim().length < 2 && { recipient: true as const }),
    ...(shipping.street.trim().length < 5 && { street: true as const }),
    ...(!POSTCODE.test(shipping.postcode.trim()) && { postcode: true as const }),
    ...(shipping.city.trim().length < 2 && { city: true as const }),
  };
}

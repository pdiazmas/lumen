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
export function parseAddress(address: string): Place {
  const found =
    /^(?<street>.+?)[,\s]+(?<postcode>\d{5})[,\s]+(?<city>.+)$/s.exec(address) ??
    // Con la ciudad delante del código: «Carrer Major 9, Lleida 25002».
    /^(?<street>.+),\s*(?<city>\D+?)[,\s]+(?<postcode>\d{5})$/s.exec(address);
  const { street = address, postcode = '', city = '' } = found?.groups ?? {};
  return { street, postcode, city };
}

/** A dónde va, sin quién lo recibe. */
type Place = Omit<Shipping, 'recipient'>;

const placeErrors = (place: Place): Partial<Record<keyof Place, true>> => ({
  ...(place.street.trim().length < 5 && { street: true as const }),
  ...(!POSTCODE.test(place.postcode.trim()) && { postcode: true as const }),
  ...(place.city.trim().length < 2 && { city: true as const }),
});

/** Los campos que faltan o están mal. */
export const shippingErrors = (shipping: Shipping): Partial<Record<keyof Shipping, true>> => ({
  ...(shipping.recipient.trim().length < 2 && { recipient: true as const }),
  ...placeErrors(shipping),
});

/** Escrita de una vez, lleva calle, código postal y ciudad. */
export const isFullAddress = (address: string) =>
  !Object.keys(placeErrors(parseAddress(address.trim()))).length;

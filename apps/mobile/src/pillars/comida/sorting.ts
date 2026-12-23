import type { RestaurantCard } from '@lumen/contracts';

/** Órdenes de la lista de locales (COM-04). `recomendado` deja el del servidor. */
export const SORTS = ['recomendado', 'valoracion', 'precio', 'rapidez'] as const;
export type Sort = (typeof SORTS)[number];

/** El orden que sigue al actual, en rueda. */
export const nextSort = (sort: Sort): Sort => SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]!;

const COMPARE: Record<
  Exclude<Sort, 'recomendado'>,
  (a: RestaurantCard, b: RestaurantCard) => number
> = {
  // Sin reseñas, al final.
  valoracion: (a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0),
  precio: (a, b) => a.priceLevel - b.priceLevel,
  rapidez: (a, b) => a.prepMinutes - b.prepMinutes,
};

/** Los locales en el orden pedido; los abiertos van siempre antes que los cerrados. */
export function sortRestaurants(list: RestaurantCard[], sort: Sort): RestaurantCard[] {
  if (sort === 'recomendado') return list;
  const compare = COMPARE[sort];
  return [...list].sort((a, b) => Number(b.open) - Number(a.open) || compare(a, b));
}

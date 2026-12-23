import type { RestaurantCard } from '@lumen/contracts';
import { nextSort, sortRestaurants } from '@/pillars/comida/sorting';

const venue = (name: string, extra: Partial<RestaurantCard>) =>
  ({ name, open: true, rating: null, priceLevel: 2, prepMinutes: 20, ...extra }) as RestaurantCard;

const names = (list: RestaurantCard[]) => list.map((r) => r.name);

describe('orden de los locales (COM-04)', () => {
  const list = [
    venue('caro', { priceLevel: 3, rating: { average: 4.8, count: 10 }, prepMinutes: 30 }),
    venue('barato', { priceLevel: 1, prepMinutes: 15 }),
    venue('cerrado', {
      priceLevel: 1,
      open: false,
      rating: { average: 5, count: 3 },
      prepMinutes: 5,
    }),
  ];

  test('recomendado deja el orden del servidor', () => {
    expect(sortRestaurants(list, 'recomendado')).toBe(list);
  });

  test('ordena por valoración, precio o rapidez con los cerrados al final', () => {
    expect(names(sortRestaurants(list, 'valoracion'))).toEqual(['caro', 'barato', 'cerrado']);
    expect(names(sortRestaurants(list, 'precio'))).toEqual(['barato', 'caro', 'cerrado']);
    expect(names(sortRestaurants(list, 'rapidez'))).toEqual(['barato', 'caro', 'cerrado']);
  });

  test('los órdenes giran en rueda', () => {
    expect(nextSort('recomendado')).toBe('valoracion');
    expect(nextSort('rapidez')).toBe('recomendado');
  });
});

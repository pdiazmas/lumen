/** Datos sintéticos de Comida para las pruebas de la app. */
import type { RestaurantCard } from '@lumen/contracts';

export const CARD: RestaurantCard = {
  id: '01900000-0000-7000-8000-0000000004a1',
  name: 'Can Segre',
  cuisine: 'catalana',
  priceLevel: 2,
  prepMinutes: 20,
  deliveryFeeCents: 190,
  delivery: true,
  pickup: true,
  open: true,
  closesAt: '23:30',
  opensAt: '13:00',
  rating: { average: 4.5, count: 12 },
  favorite: false,
  reservable: true,
  bookingDiscountPercent: 0,
  recommended: false,
};

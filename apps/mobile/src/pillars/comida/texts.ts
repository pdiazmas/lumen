import {
  ORDER_DELIVERY_MINUTES,
  type Order,
  type OrderMode,
  type RatingSummary,
  type RestaurantCard,
} from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useFormatDate } from '@/shell/useFormatDate';

/** Margen que se enseña sobre el tiempo de cocina: «25–35 min». */
const MINUTES_MARGIN = 10;

/** «Catalana · 25–35 min · €€»: lo que hace falta para elegir restaurante de un vistazo. */
export function useRestaurantSummary() {
  const { t } = useTranslation();
  return (restaurant: RestaurantCard, mode: OrderMode) => {
    const from = restaurant.prepMinutes + (mode === 'domicilio' ? ORDER_DELIVERY_MINUTES : 0);
    return [
      t(`comida.cuisine.${restaurant.cuisine}`),
      t('comida.minutes', { from, to: from + MINUTES_MARGIN }),
      '€'.repeat(restaurant.priceLevel),
    ].join(' · ');
  };
}

export const isActive = (order: Order) =>
  order.status !== 'entregado' && order.status !== 'cancelado';

/** El nombre de un estado: un pedido para recoger no se «entrega», se recoge. */
export const statusKey = (order: Order, status: Order['status'] = order.status) =>
  status === 'entregado' && order.mode === 'recoger'
    ? 'comida.pickedUp'
    : `comida.status.${status}`;

/** «En cocina · llega sobre las 21:40»: el estado de un pedido y su hora estimada. */
export function useOrderStatus() {
  const { t } = useTranslation();
  const time = useFormatDate({ timeStyle: 'short' });
  return (order: Order) => {
    const status = t(statusKey(order));
    if (!isActive(order)) return status;
    const key = order.mode === 'domicilio' ? 'comida.arrivesAt' : 'comida.readyAtTime';
    return `${status} · ${t(key, { time: time(order.etaAt) })}`;
  };
}

/** «4,5 · 12 reseñas», con la media en el formato del idioma. */
export function useRatingLabel() {
  const { t, i18n } = useTranslation();
  const average = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (rating: RatingSummary) =>
    t('comida.rating', { average: average.format(rating.average), count: rating.count });
}

const pad = (n: number) => String(n).padStart(2, '0');
/** El día del calendario del móvil, `AAAA-MM-DD`, tantos días después de hoy. */
export function dayFromToday(days: number, now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** «Hoy», «Mañana» o «mié, 24 dic» para un día `AAAA-MM-DD`. */
export function useDayLabel() {
  const { t } = useTranslation();
  const date = useFormatDate({ weekday: 'short', day: 'numeric', month: 'short' });
  return (day: string) => {
    if (day === dayFromToday(0)) return t('comida.today');
    if (day === dayFromToday(1)) return t('comida.tomorrow');
    return date(`${day}T12:00:00`);
  };
}

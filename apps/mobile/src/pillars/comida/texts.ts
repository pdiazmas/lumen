import {
  ORDER_ACCEPT_MINUTES,
  ISSUE_WINDOW_HOURS,
  PICKUP_WINDOW_MINUTES,
  ORDER_DELIVERY_MINUTES,
  type Allergen,
  type IssueReason,
  type Dish,
  type Order,
  type OrderMode,
  type RatingSummary,
  type RestaurantCard,
} from '@lumen/contracts';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useDecimal } from '@/shell/useDecimal';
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

/** «Abierto hasta las 23:30», «Cerrado · abre a las 13:00»: cuándo se puede pedir. */
export function useOpening() {
  const { t } = useTranslation();
  return ({ open, opensAt, closesAt }: Pick<RestaurantCard, 'open' | 'opensAt' | 'closesAt'>) => {
    if (open) {
      return opensAt === closesAt
        ? t('comida.openAlways')
        : t('comida.openUntil', { time: closesAt });
    }
    return opensAt ? t('comida.opensLater', { time: opensAt }) : t('comida.notTaking');
  };
}

export const isActive = (order: Order) =>
  order.status !== 'entregado' && order.status !== 'cancelado';

/** El nombre de un estado: un pedido para recoger no se «entrega», se recoge. */
export const statusKey = (
  order: Pick<Order, 'status' | 'mode'>,
  status: Order['status'] = order.status,
) =>
  status === 'entregado' && order.mode === 'recoger'
    ? 'comida.pickedUp'
    : `comida.status.${status}`;

/** Qué ha pasado: a quien va a por su pedido no le «llega», se lo dan. */
export const issueReasonKey = (reason: IssueReason, mode?: OrderMode) =>
  reason === 'no-llego' && mode === 'recoger'
    ? 'comida.issue.notHanded'
    : `comida.issue.reason.${reason}`;

/** «4F2A1»: lo que se dice en el mostrador. Es el final del identificador; el principio es la fecha. */
export const shortCode = (id: string) => id.slice(-5).toUpperCase();

/** «Gluten, Lácteos». */
export function useAllergenNames() {
  const { t } = useTranslation();
  return (list: readonly Allergen[]) =>
    list.map((allergen) => t(`comida.allergen.${allergen}`)).join(', ');
}

/** «Contiene: Gluten. Puede contener: Soja.»: lo mismo que la ficha del plato, en una línea. */
export function useAllergenLine() {
  const { t } = useTranslation();
  const names = useAllergenNames();
  return ({ allergens, traces }: Pick<Dish, 'allergens' | 'traces'>) =>
    [
      allergens.length ? t('comida.contains', { list: names(allergens) }) : t('comida.noAllergens'),
      ...(traces.length ? [t('comida.traces', { list: names(traces) })] : []),
    ].join(' ');
}

/** La hora de un paso en 24 horas, como los horarios de los locales y las reservas. */
export const useClock = () => useFormatDate({ timeStyle: 'short', hourCycle: 'h23' });

/** «En cocina · llega sobre las 21:40»: el estado de un pedido y su hora estimada. */
export function useOrderStatus() {
  const { t } = useTranslation();
  const time = useClock();
  return (order: Order) => {
    const status = t(statusKey(order));
    if (!isActive(order) || order.status === 'listo') return status;
    const key = order.mode === 'domicilio' ? 'comida.arrivesAt' : 'comida.readyAtTime';
    return `${status} · ${t(key, { time: time(order.etaAt) })}`;
  };
}

/**
 * «4,5 · 12 reseñas», con la media en el formato del idioma. La versión hablada dice que son
 * estrellas, que en pantalla lo cuenta el icono.
 */
export function useRatingLabel(key: 'comida.rating' | 'comida.ratingSpoken' = 'comida.rating') {
  const { t } = useTranslation();
  const decimal = useDecimal();
  return (rating: RatingSummary) =>
    t(key, { average: decimal(rating.average), count: rating.count });
}

export { dayFromToday, useDayLabel } from '@/shell/calendarDay';

/** Hasta cuándo se recupera lo pagado. En un grupo, el envío solo si no lo necesitan los demás. */
export function cancellationText(
  { deliveryFeeCents, groupId }: Pick<Order, 'deliveryFeeCents'> & { groupId?: string | null },
  t: TFunction,
) {
  const count = ORDER_ACCEPT_MINUTES;
  if (!deliveryFeeCents) return t('comida.cancellationPickup', { count });
  return t(groupId ? 'comida.cancellationGroupFee' : 'comida.cancellationDelivery', { count });
}

/** Cuándo se acaba el plazo para reclamar un pedido desde la app. */
export function claimUntil({ mode, etaAt, readyAt }: Pick<Order, 'mode' | 'etaAt' | 'readyAt'>) {
  const done =
    mode === 'domicilio' ? Date.parse(etaAt) : Date.parse(readyAt) + PICKUP_WINDOW_MINUTES * 60_000;
  return new Date(done + ISSUE_WINDOW_HOURS * 3_600_000).toISOString();
}

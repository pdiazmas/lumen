import type {
  RatingSummary,
  SellerOrder,
  ShopOrder,
  ShopOrderItem,
  ShopOrderStatus,
} from '@lumen/contracts';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useDecimal } from '@/shell/useDecimal';
import { useFormatDate } from '@/shell/useFormatDate';
import { useIntlLocale } from '@/shell/useIntlLocale';

/** La nota y las ventas: «★ 4,8 (5) · 12 vendidos» para ver y la frase entera para oír. */
export function useProductFacts() {
  const { t } = useTranslation();
  const decimal = useDecimal();
  const whole = new Intl.NumberFormat(useIntlLocale());
  return ({ rating, sold }: { rating: RatingSummary | null; sold: number }) => {
    const average = rating && decimal(rating.average);
    const sales = sold > 0 && t('tienda.sold', { count: sold, amount: whole.format(sold) });
    const join = (parts: (string | false | null)[], by: string) => parts.filter(Boolean).join(by);
    return {
      seen: join([rating && `★ ${average} (${whole.format(rating.count)})`, sales], ' · '),
      spoken: join(
        [rating && t('tienda.ratingSpoken', { average, count: rating.count }), sales],
        ', ',
      ),
    };
  };
}

/** «Envío gratis» o «Envío: 3,50 €». */
export function useShippingText() {
  const { t } = useTranslation();
  const euros = useEuros();
  return (cents: number) =>
    cents ? t('tienda.shippingCost', { amount: euros(cents) }) : t('tienda.freeShipping');
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff]/;
/** Un nombre en árabe o hebreo va aislado: si no, descoloca la cantidad y el paréntesis de al lado. */
const isolated = (name: string) => (RIGHT_TO_LEFT.test(name) ? `\u2068${name}\u2069` : name);

/** «Camiseta (M)»; sin opciones, solo el nombre. */
export const optionTitle = (name: string, option: string) =>
  option ? `${isolated(name)} (${isolated(option)})` : isolated(name);

/** «2 × Camiseta (M)». */
export const itemTitle = ({ quantity, name, variantName }: ShopOrderItem) =>
  `${quantity} × ${optionTitle(name, variantName)}`;

export const openProduct = (id: string) =>
  router.push({ pathname: '/tienda/producto/[id]', params: { id } });

/** A pagar solo esto. Lleva el precio que se ha visto: si cambia, se dice. */
export const buyNow = (variantId: string, seenCents: number) =>
  router.push({
    pathname: '/tienda/comprar',
    params: { opcion: variantId, visto: String(seenCents) },
  });

/** Un pedido del que aún se espera algo: que llegue o que se cierre lo que se ha pedido. */
export const isOngoing = ({ status }: { status: ShopOrderStatus }) =>
  status === 'preparando' ||
  status === 'enviado' ||
  status === 'incidencia' ||
  status === 'devolucion';

/** Acabó sin venta: cancelado o devuelto. */
export const isClosed = ({ status }: { status: ShopOrderStatus }) =>
  status === 'cancelado' || status === 'devuelto';

/** Lo decide el equipo de LUMEN: es lo único abierto que no tiene plazo. */
export const inReview = ({ status, deadline }: Pick<ShopOrder, 'status' | 'deadline'>) =>
  (status === 'incidencia' || status === 'devolucion') && !deadline;

/** Quien compró quiere devolverlo y la tienda no ha dicho a dónde. */
export const lacksReturnAddress = ({ status, waiting, returnSentAt }: SellerOrder) =>
  status === 'devolucion' && waiting && !returnSentAt;

/** Qué toca hacer con una venta, con su fecha. */
export function useSaleText() {
  const { t } = useTranslation();
  const day = useFormatDate({ dateStyle: 'long' });
  return (order: SellerOrder): string => {
    const { status, deadline, returnSentAt, returnedBy, upheld, decided, cancelledBy } = order;
    const say = (key: string) =>
      t(`tienda.sell.text.${key}`, { date: deadline ? day(deadline) : '' });
    if (status === 'cancelado') return say(`cancelledBy.${cancelledBy ?? 'plazo'}`);
    if (status === 'devuelto') return say(`returnedBy.${returnedBy ?? 'tienda'}`);
    if (order.paid) return say('paid');
    if (upheld) return say('upheld');
    if (inReview(order)) return say(order.disputeText ? 'disputed' : 'review');
    if (lacksReturnAddress(order)) return say('noAddress');
    if (status === 'entregado' && decided) return say('decided');
    return say(status === 'devolucion' && returnSentAt ? 'returning' : status);
  };
}

/** Qué está pasando con un pedido propio y qué viene después, con sus fechas. */
export function useOrderText() {
  const { t } = useTranslation();
  const euros = useEuros();
  const day = useFormatDate({ dateStyle: 'long' });
  return (order: ShopOrder): string => {
    const values = {
      shop: order.shopName,
      amount: euros(order.totalCents),
      date: order.deadline ? day(order.deadline) : '',
      day: day(order.returnSentAt ?? order.shippedAt ?? order.createdAt),
    };
    const say = (key: string) => t(`tienda.orderText.${key}`, values);
    if (inReview(order)) return say(order.disputeText ? 'disputed' : 'review');
    switch (order.status) {
      case 'preparando':
        return say('preparando');
      case 'enviado':
        return say('enviado');
      case 'entregado':
        if (order.upheld) return say('upheld');
        if (order.returnLapsed) return say('returnLapsed');
        // Se puede reclamar porque nadie lo ha confirmado: se dio por entregado al pasar el plazo.
        return say(order.canClaim ? 'assumed' : order.decided ? 'decided' : 'entregado');
      case 'incidencia':
        return say('incidencia');
      case 'devolucion':
        return say(
          order.returnSentAt ? 'returning' : order.returnAddress ? 'devolucion' : 'noAddress',
        );
      default: {
        const why = order.cancelledBy
          ? say(`cancelledBy.${order.cancelledBy}`)
          : order.returnedBy
            ? say(`returnedBy.${order.returnedBy}`)
            : '';
        const money = say(order.refundedCents ? 'refunded' : 'refunding');
        return [why, money].filter(Boolean).join(' ');
      }
    }
  };
}

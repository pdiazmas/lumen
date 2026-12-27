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

/** «Camiseta (M)»; sin opciones, solo el nombre. */
export const optionTitle = (name: string, option: string) =>
  option ? `${name} (${option})` : name;

/** «2 × Camiseta (M)». */
export const itemTitle = ({ quantity, name, variantName }: ShopOrderItem) =>
  `${quantity} × ${optionTitle(name, variantName)}`;

/** El número corto con el que se habla de un pedido: el final de su identificador. */
export const orderNumber = (id: string) => id.slice(-8).toUpperCase();

export const openProduct = (id: string) =>
  router.push({ pathname: '/tienda/producto/[id]', params: { id } });

/** Un pedido del que aún se espera algo: que llegue o que se cierre lo que se ha pedido. */
export const isOngoing = ({ status }: { status: ShopOrderStatus }) =>
  status === 'preparando' ||
  status === 'enviado' ||
  status === 'incidencia' ||
  status === 'devolucion';

/** Acabó sin venta: cancelado o devuelto. */
export const isClosed = ({ status }: { status: ShopOrderStatus }) =>
  status === 'cancelado' || status === 'devuelto';

/** Una venta que espera algo de la tienda: enviarla, contestar o confirmar que ha vuelto. */
export const needsSeller = ({ status, disputeText }: SellerOrder) =>
  status === 'preparando' || ((status === 'incidencia' || status === 'devolucion') && !disputeText);

/** Qué toca hacer con una venta, con su fecha. */
export function useSaleText() {
  const { t } = useTranslation();
  const day = useFormatDate({ dateStyle: 'long' });
  return (order: SellerOrder): string => {
    const { status, deadline, returnSentAt, disputeText, upheld, cancelledBy } = order;
    const say = (key: string) =>
      t(`tienda.sell.text.${key}`, { date: deadline ? day(deadline) : '' });
    if (status === 'cancelado') return say(`cancelledBy.${cancelledBy ?? 'plazo'}`);
    if (status === 'devuelto') return say('devuelto');
    if (upheld) return say('upheld');
    if (disputeText) return say('disputed');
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
    if (order.disputeText && order.status !== 'devuelto' && !order.upheld) return say('disputed');
    switch (order.status) {
      case 'preparando':
        return say('preparando');
      case 'enviado':
        return say('enviado');
      case 'entregado':
        return say(order.upheld ? 'upheld' : 'entregado');
      case 'incidencia':
        return say('incidencia');
      case 'devolucion':
        return say(
          order.returnSentAt ? 'returning' : order.returnAddress ? 'devolucion' : 'noAddress',
        );
      default: {
        const why = order.cancelledBy ? say(`cancelledBy.${order.cancelledBy}`) : '';
        const money = say(order.refundedCents ? 'refunded' : 'refunding');
        return [why, money].filter(Boolean).join(' ');
      }
    }
  };
}

import type { RatingSummary, ShopOrderItem, ShopOrderStatus } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';

/** «4,8 · 12 vendidos», con lo que haya. */
export function useProductFacts() {
  const { t, i18n } = useTranslation();
  const decimal = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return ({ rating, sold }: { rating: RatingSummary | null; sold: number }) =>
    [
      rating && `★ ${decimal.format(rating.average)} (${rating.count})`,
      sold > 0 && t('tienda.sold', { count: sold }),
    ]
      .filter(Boolean)
      .join(' · ');
}

/** «Envío gratis» o «Envío: 3,50 €». */
export function useShippingText() {
  const { t } = useTranslation();
  const euros = useEuros();
  return (cents: number) =>
    cents ? t('tienda.shippingCost', { amount: euros(cents) }) : t('tienda.freeShipping');
}

/** «2 × Camiseta (M)». */
export const itemTitle = ({ quantity, name, variantName }: ShopOrderItem) =>
  `${quantity} × ${name}${variantName ? ` (${variantName})` : ''}`;

/** Un pedido del que aún se espera algo: que llegue o que se cierre su devolución. */
export const isOngoing = ({ status }: { status: ShopOrderStatus }) =>
  status === 'preparando' || status === 'enviado' || status === 'devolucion';

import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { SummaryCard, SummaryLines } from '@/center/SummaryCard';
import { tiendaApi } from './api';
import { isOngoing, itemTitle } from './texts';

const loadOrders = () => tiendaApi.orders();

/**
 * La Tienda en Inicio (TRV-02): el pedido que está en camino o, sin ninguno, una invitación a
 * mirar. Si la Tienda no responde, Inicio sigue sin esta tarjeta.
 */
export default function TiendaHomeSummary() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(loadOrders);
  if (!data) return null;
  const ongoing = data.orders.filter(isOngoing);
  // Primero lo que está a punto de llegar.
  const order = ongoing.find(({ status }) => status === 'enviado') ?? ongoing[0];
  const title = order ? t(`tienda.status.${order.status}`) : t('tienda.homeTitle');
  const others = ongoing.length - 1;
  const text = order
    ? [
        order.items.map(itemTitle).join(', '),
        others > 0 && t('tienda.moreOrders', { count: others }),
      ]
        .filter(Boolean)
        .join(' · ')
    : t('tienda.homeText');
  return (
    <SummaryCard
      icon="tienda"
      label={t('nav.tienda')}
      href={order ? { pathname: '/tienda/pedido/[id]', params: { id: order.id } } : '/tienda'}
      accessibilityLabel={`${title}. ${text}`}
    >
      <SummaryLines title={title} text={text} />
    </SummaryCard>
  );
}

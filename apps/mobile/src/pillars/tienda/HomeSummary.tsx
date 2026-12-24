import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { SummaryCard, SummaryLines } from '@/center/SummaryCard';
import { tiendaApi } from './api';
import { isOngoing, itemTitle } from './texts';

/**
 * La Tienda en Inicio (TRV-02): el pedido que está en camino o, sin ninguno, una invitación a
 * mirar. Si la Tienda no responde, Inicio sigue sin esta tarjeta.
 */
export default function TiendaHomeSummary() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(tiendaApi.orders);
  if (!data) return null;
  const order = data.orders.find(isOngoing);
  const title = order ? t(`tienda.status.${order.status}`) : t('tienda.homeTitle');
  const text = order ? order.items.map(itemTitle).join(', ') : t('tienda.homeText');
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

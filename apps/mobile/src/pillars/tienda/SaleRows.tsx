import { shopOrderNumber, type SellerOrder } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { ItemsRow } from './ProductRow';
import { isClosed } from './texts';

/** Ventas en una lista: qué, en qué está, de cuándo y lo que se gana con ella. */
export function SaleRows({
  title,
  orders,
  onOpen,
}: {
  title: string;
  orders: SellerOrder[];
  onOpen: (order: SellerOrder) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ dateStyle: 'medium' });
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      {orders.map((order, i) => (
        <ItemsRow
          key={order.id}
          items={order.items}
          subtitle={[
            t(`tienda.sell.status.${order.status}`),
            // Con algo por hacer importa hasta cuándo, no de qué día es.
            order.waiting && order.deadline
              ? t('tienda.sell.before', { date: date(order.deadline) })
              : date(order.createdAt),
            shopOrderNumber(order.id),
          ].join(' · ')}
          // De lo cancelado o devuelto no se cobra nada.
          amount={isClosed(order) ? undefined : euros(order.netCents)}
          last={i === orders.length - 1}
          onPress={() => onOpen(order)}
        />
      ))}
    </ListSection>
  );
}

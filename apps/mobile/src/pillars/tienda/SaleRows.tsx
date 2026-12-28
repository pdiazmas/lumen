import { shopOrderNumber, type SellerOrder } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { useShortDate } from '@/shell/useShortDate';
import { OrderRows } from './OrderRows';
import { isClosed, stageOf } from './texts';

/** Ventas en una lista: qué, en qué está, de cuándo y lo que se gana con ella. */
export function SaleRows(list: {
  title: string;
  orders: SellerOrder[];
  onOpen: (order: SellerOrder) => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useShortDate();
  return (
    <OrderRows
      {...list}
      line={(order) =>
        [
          t(`tienda.sell.status.${stageOf(order)}`),
          // Con algo por hacer importa hasta cuándo, no de qué día es.
          order.waiting && order.deadline
            ? t('tienda.sell.before', { date: date(order.deadline) })
            : date(order.createdAt),
          shopOrderNumber(order.id),
        ].join(' · ')
      }
      // De lo cancelado o devuelto no se cobra nada.
      amount={(order) => (isClosed(order) ? undefined : euros(order.netCents))}
    />
  );
}

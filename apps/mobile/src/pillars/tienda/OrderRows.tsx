import type { ShopOrder } from '@lumen/contracts';
import { ListSection } from '@/shell/ListSection';
import { ItemsRow } from './ProductRow';

/** Pedidos o ventas en una lista con título; sin ninguno, no sale. */
export function OrderRows<T extends Pick<ShopOrder, 'id' | 'items'>>({
  title,
  orders,
  line,
  amount,
  onOpen,
}: {
  title: string;
  orders: T[];
  /** En qué está, de quién y de cuándo. */
  line: (order: T) => string;
  amount: (order: T) => string | undefined;
  onOpen: (order: T) => void;
}) {
  if (!orders.length) return null;
  return (
    <ListSection title={title}>
      {orders.map((order, i) => (
        <ItemsRow
          key={order.id}
          items={order.items}
          subtitle={line(order)}
          amount={amount(order)}
          last={i === orders.length - 1}
          onPress={() => onOpen(order)}
        />
      ))}
    </ListSection>
  );
}

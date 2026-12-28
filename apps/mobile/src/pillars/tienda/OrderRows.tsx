import type { ShopOrder } from '@lumen/contracts';
import { ListSection } from '@/shell/ListSection';
import { ItemsRow } from './ProductRow';

/** El último punto baja de línea con lo suyo: solo, al final de la anterior, no separa nada. */
const joined = (parts: string[]) =>
  `${parts.slice(0, -1).join(' · ')} ${`· ${parts.at(-1)}`.replaceAll(' ', '\u00a0')}`;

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
  /** En qué está, de quién y de cuándo; lo último no se parte. */
  line: (order: T) => string[];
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
          subtitle={joined(line(order))}
          amount={amount(order)}
          last={i === orders.length - 1}
          onPress={() => onOpen(order)}
        />
      ))}
    </ListSection>
  );
}

import type { Order } from '@lumen/contracts';
import type { TFunction } from 'i18next';

interface TicketFormat {
  t: TFunction;
  euros: (cents: number) => string;
  date: (iso: string) => string;
}

/**
 * Ticket de un pedido en texto (COM-36), para guardarlo o enviarlo: qué se pidió, a cuánto y lo
 * que se ha devuelto. No es una factura: no lleva datos fiscales.
 */
export function orderTicket(order: Order, { t, euros, date }: TicketFormat): string {
  const items = order.items.map(
    (item) => `${item.quantity} × ${item.name}  ${euros(item.quantity * item.unitPriceCents)}`,
  );
  return [
    `${t('comida.ticket')} · ${order.restaurantName}`,
    date(order.createdAt),
    ...items,
    `${t('comida.subtotal')}: ${euros(order.subtotalCents)}`,
    ...(order.deliveryFeeCents
      ? [`${t('comida.delivery')}: ${euros(order.deliveryFeeCents)}`]
      : []),
    `${t('comida.total')}: ${euros(order.totalCents)}`,
    ...(order.refundedCents ? [`${t('comida.refunded')}: ${euros(order.refundedCents)}`] : []),
    t('comida.ticketNote'),
  ].join('\n');
}

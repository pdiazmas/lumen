import { SETTLEMENT_COMMISSION_PERCENT, type Order, type Settlement } from '@lumen/contracts';
import type { TFunction } from 'i18next';
import { shortCode } from './texts';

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
    `${t('comida.orderCode', { code: shortCode(order.id) })} · ${date(order.createdAt)}`,
    t(`comida.mode.${order.mode}`),
    ...items,
    `${t('comida.subtotal')}: ${euros(order.subtotalCents)}`,
    ...(order.deliveryFeeCents
      ? [`${t('comida.shipping')}: ${euros(order.deliveryFeeCents)}`]
      : []),
    `${t('comida.total')}: ${euros(order.totalCents)}`,
    ...(order.refundedCents ? [`${t('comida.refunded')}: ${euros(order.refundedCents)}`] : []),
    t('comida.ticketNote'),
  ].join('\n');
}

/**
 * Factura de la comisión de LUMEN en una liquidación (EMP-04), en texto para guardarla o enviarla
 * a la gestoría: lo vendido, la comisión y lo ingresado.
 */
export function commissionInvoice(
  restaurant: string,
  settlement: Settlement,
  { t, euros, date }: TicketFormat,
): string {
  return [
    `${t('comida.settle.invoice')} · ${restaurant}`,
    `${date(settlement.createdAt)} · ${settlement.id}`,
    `${t('comida.settle.sales')}: ${euros(settlement.grossCents)}`,
    `${t('comida.settle.commission', { percent: SETTLEMENT_COMMISSION_PERCENT })}: ${euros(settlement.commissionCents)}`,
    `${t('comida.settle.net')}: ${euros(settlement.netCents)}`,
    t('comida.settle.invoiceNote'),
  ].join('\n');
}

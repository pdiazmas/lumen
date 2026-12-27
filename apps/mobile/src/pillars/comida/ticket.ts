import {
  ISSUE_WINDOW_HOURS,
  type Dish,
  SETTLEMENT_COMMISSION_PERCENT,
  type Order,
  type Settlement,
} from '@lumen/contracts';
import type { TFunction } from 'i18next';
import { cancellationText, shortCode } from './texts';

interface TicketFormat {
  t: TFunction;
  euros: (cents: number) => string;
  date: (iso: string) => string;
}

interface Allergens {
  allergenLine: (dish: Pick<Dish, 'allergens' | 'traces'>) => string;
}

/**
 * Ticket de un pedido en texto (COM-36), para guardarlo o enviarlo: qué se pidió, a cuánto y lo
 * que se ha devuelto, con los alérgenos, cómo se cancelaba y hasta cuándo se reclama. No es una factura: no lleva datos fiscales.
 */
export function orderTicket(
  order: Order,
  { t, euros, date, allergenLine }: TicketFormat & Allergens,
): string {
  const cancelled = order.status === 'cancelado';
  const items = order.items.flatMap(({ allergens, traces, ...item }) => [
    `${item.quantity} × ${item.name}  ${euros(item.quantity * item.unitPriceCents)}`,
    ...(allergens && traces ? [`  ${allergenLine({ allergens, traces })}`] : []),
  ]);
  return [
    `${t('comida.ticket')} · ${order.restaurantName}`,
    ...(order.venueAddress ? [order.venueAddress] : []),
    `${t('comida.orderCode', { code: shortCode(order.id) })} · ${date(order.createdAt)}`,
    t(`comida.mode.${order.mode}`),
    ...(cancelled ? [t('comida.status.cancelado')] : []),
    ...items,
    `${t('comida.subtotal')}: ${euros(order.subtotalCents)}`,
    ...(order.deliveryFeeCents
      ? [`${t('comida.shipping')}: ${euros(order.deliveryFeeCents)}`]
      : []),
    `${t('comida.total')}: ${euros(order.totalCents)}`,
    ...(order.refundedCents ? [`${t('comida.refunded')}: ${euros(order.refundedCents)}`] : []),
    t('comida.ticketPaid'),
    // De un pedido cancelado no hay nada que cancelar ni que reclamar.
    ...(cancelled
      ? []
      : [
          `${t('comida.cancellation')}: ${cancellationText(order, t)}`,
          t('comida.ticketClaim', { hours: ISSUE_WINDOW_HOURS }),
        ]),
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
    ...(settlement.shippingCents
      ? [`${t('comida.settle.shipping')}: ${euros(settlement.shippingCents)}`]
      : []),
    t('comida.settle.invoiceNote'),
  ].join('\n');
}

import {
  ORDER_ACCEPT_MINUTES,
  ORDER_DELIVERY_MINUTES,
  type OrderCancellation,
  type OrderMode,
  type OrderStatus,
} from '@lumen/contracts';

const MINUTE_MS = 60_000;
/** Un pedido para recoger se da por recogido media hora después de estar listo. */
const PICKUP_WINDOW_MINUTES = 30;

export interface OrderTimes {
  mode: OrderMode;
  createdAt: Date;
  cancelledAt: Date | null;
  prepMinutes: number;
  totalCents: number;
  deliveryFeeCents: number;
}

const plus = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE_MS);

/**
 * Los pasos de un pedido salen de su hora: aún no hay panel de restaurante (COM-28) ni reparto
 * propio (COM-30) que los marquen, así que el restaurante simulado acepta, cocina y entrega a su
 * ritmo. Cuando existan, estos tiempos pasarán a ser estimaciones y el estado, un dato guardado.
 */
export function timeline(order: OrderTimes) {
  const acceptedAt = plus(order.createdAt, ORDER_ACCEPT_MINUTES);
  const readyAt = plus(acceptedAt, order.prepMinutes);
  const delivery = order.mode === 'domicilio';
  const etaAt = delivery ? plus(readyAt, ORDER_DELIVERY_MINUTES) : readyAt;
  const doneAt = delivery ? etaAt : plus(readyAt, PICKUP_WINDOW_MINUTES);
  return { acceptedAt, readyAt, etaAt, doneAt };
}

export function statusOf(order: OrderTimes, now: Date): OrderStatus {
  if (order.cancelledAt) return 'cancelado';
  const { acceptedAt, readyAt, doneAt } = timeline(order);
  if (now < acceptedAt) return 'recibido';
  if (now < readyAt) return 'en-cocina';
  if (now < doneAt) return order.mode === 'domicilio' ? 'en-camino' : 'listo';
  return 'entregado';
}

/** El restaurante puede rechazar un pedido hasta que sale de cocina. */
export function rejectable(order: OrderTimes, now: Date): boolean {
  const status = statusOf(order, now);
  return status === 'recibido' || status === 'en-cocina';
}

/**
 * Política de cancelación (COM-38): gratis hasta que el restaurante acepta; con la comida ya en
 * cocina se devuelve solo el envío; cuando ha salido o está lista ya no se puede cancelar. Con
 * `keepsFee` el envío no se devuelve: lo paga por el resto de su grupo.
 */
export function cancellationOf(order: OrderTimes, now: Date, keepsFee = false): OrderCancellation {
  const status = statusOf(order, now);
  const feeCents = keepsFee ? 0 : order.deliveryFeeCents;
  const dishesCents = order.totalCents - order.deliveryFeeCents;
  if (status === 'recibido') return { allowed: true, refundCents: dishesCents + feeCents };
  if (status === 'en-cocina') return { allowed: true, refundCents: feeCents };
  return { allowed: false, refundCents: 0 };
}

/** Tramo recorrido del reparto, de 0 a 1; `null` si el pedido no está en camino (COM-34). */
export function courierProgress(order: OrderTimes, now: Date): number | null {
  if (statusOf(order, now) !== 'en-camino') return null;
  const { readyAt, etaAt } = timeline(order);
  return (now.getTime() - readyAt.getTime()) / (etaAt.getTime() - readyAt.getTime());
}

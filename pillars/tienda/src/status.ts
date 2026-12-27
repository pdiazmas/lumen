import {
  AUTO_DELIVERY_DAYS,
  CLAIM_LIMIT_DAYS,
  RETURN_DAYS,
  RETURN_LIMIT_DAYS,
  RETURN_SEND_DAYS,
  SHIP_LIMIT_DAYS,
  type ShopOrderStatus,
} from '@lumen/contracts';
import type { orders } from './schema';

export type OrderRow = typeof orders.$inferSelect;

export const DAY_MS = 86_400_000;
const plusDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY_MS);

/** Lo que pagó quien compró por este pedido; si se cancela o se devuelve, vuelve entero. */
export const totalOf = (row: OrderRow) => row.subtotalCents + row.shippingCents;
/** Lo que cobra quien vende: productos y envío, sin las comisiones de LUMEN; nada si se devolvió. */
export const netOf = (row: OrderRow) =>
  row.cancelledAt || row.returnedAt
    ? 0
    : totalOf(row) - row.commissionCents - row.adCommissionCents;

export const shipBy = (row: OrderRow) => plusDays(row.createdAt, SHIP_LIMIT_DAYS);

/** Cuándo llegó: lo que dijo quien compró o, si no dijo nada, pasado el plazo desde el envío. */
export function deliveryOf(row: OrderRow, now: Date): Date | null {
  if (row.deliveredAt || !row.shippedAt) return row.deliveredAt;
  const assumed = plusDays(row.shippedAt, AUTO_DELIVERY_DAYS);
  return now >= assumed ? assumed : null;
}

const sendBy = (row: OrderRow) =>
  row.returnAskedAt && plusDays(row.returnAskedAt, RETURN_SEND_DAYS);

/** Pidió devolverlo y no lo mandó a tiempo: vuelve a contar como entregado. */
const returnLapsed = (row: OrderRow, now: Date) =>
  !row.returnSentAt && !row.disputedAt && now >= (sendBy(row) ?? now) && !!row.returnAskedAt;

export function statusOf(row: OrderRow, now: Date): ShopOrderStatus {
  if (row.cancelledAt) return 'cancelado';
  if (row.returnedAt) return 'devuelto';
  if (row.upheldAt) return 'entregado';
  if (row.claimedAt) return 'incidencia';
  if (row.returnAskedAt && !returnLapsed(row, now)) return 'devolucion';
  if (deliveryOf(row, now)) return 'entregado';
  return row.shippedAt ? 'enviado' : 'preparando';
}

export function returnUntil(row: OrderRow, now: Date): Date | null {
  if (statusOf(row, now) !== 'entregado' || row.returnAskedAt || row.upheldAt) return null;
  const until = plusDays(deliveryOf(row, now)!, RETURN_DAYS);
  return now < until ? until : null;
}

/** Se puede decir «No me ha llegado»: enviado, o dado por entregado sin que nadie lo confirmara. */
export const canClaim = (row: OrderRow, now: Date) =>
  statusOf(row, now) === 'enviado' ||
  (statusOf(row, now) === 'entregado' && !row.deliveredAt && !!returnUntil(row, now));

/** Hasta cuándo dura el paso en el que está; nulo si no corre ningún plazo o decide el equipo. */
export function deadlineOf(row: OrderRow, now: Date): Date | null {
  if (row.disputedAt) return null;
  switch (statusOf(row, now)) {
    case 'preparando':
      return shipBy(row);
    case 'enviado':
      return plusDays(row.shippedAt!, AUTO_DELIVERY_DAYS);
    case 'entregado':
      return returnUntil(row, now);
    case 'incidencia':
      return plusDays(row.claimedAt!, CLAIM_LIMIT_DAYS);
    case 'devolucion':
      return row.returnSentAt ? plusDays(row.returnSentAt, RETURN_LIMIT_DAYS) : sendBy(row);
    default:
      return null;
  }
}

/** La tienda ha dejado pasar su plazo: para enviar, para contestar o para confirmar una devolución. */
export function overdue(row: OrderRow, now: Date): 'cancelar' | 'devolver' | null {
  const deadline = deadlineOf(row, now);
  if (!deadline || now < deadline) return null;
  const status = statusOf(row, now);
  if (status === 'preparando') return 'cancelar';
  return status === 'incidencia' || status === 'devolucion' ? 'devolver' : null;
}

/** Entregado y sin poder devolverse ya: se ingresa a quien vende. */
export const payable = (row: OrderRow, now: Date) =>
  statusOf(row, now) === 'entregado' && !returnUntil(row, now);

/** Cuándo se ingresará, si nadie reclama; nulo mientras no se sepa. */
export function payAt(row: OrderRow, now: Date): Date | null {
  if (row.payoutId) return row.settledAt;
  const status = statusOf(row, now);
  if (status === 'enviado') return plusDays(row.shippedAt!, AUTO_DELIVERY_DAYS + RETURN_DAYS);
  return status === 'entregado' ? (returnUntil(row, now) ?? now) : null;
}

/** Espera algo de la tienda: enviarlo, contestar o confirmar que lo devuelto ha llegado. */
export function waitsForShop(row: OrderRow, now: Date): boolean {
  const status = statusOf(row, now);
  if (status === 'preparando') return true;
  if (row.disputedAt) return false;
  return status === 'incidencia' || (status === 'devolucion' && !!row.returnSentAt);
}

import {
  AUTO_DELIVERY_DAYS,
  RETURN_DAYS,
  RETURN_LIMIT_DAYS,
  SHIP_LIMIT_DAYS,
  type ShopOrderStatus,
} from '@lumen/contracts';
import type { orders } from './schema';

export type OrderRow = typeof orders.$inferSelect;

const DAY_MS = 86_400_000;
const plusDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY_MS);

/** Lo que pagó quien compró por este pedido; si se cancela o se devuelve, vuelve entero. */
export const totalOf = (row: OrderRow) => row.subtotalCents + row.shippingCents;
/** Lo que cobra quien vende: productos y envío, sin las comisiones de LUMEN. */
export const netOf = (row: OrderRow) => totalOf(row) - row.commissionCents - row.adCommissionCents;

export const shipBy = (row: OrderRow) => plusDays(row.createdAt, SHIP_LIMIT_DAYS);

/** Cuándo llegó: lo que dijo quien compró o, si no dijo nada, pasado el plazo desde el envío. */
export function deliveryOf(row: OrderRow, now: Date): Date | null {
  if (row.deliveredAt || !row.shippedAt) return row.deliveredAt;
  const assumed = plusDays(row.shippedAt, AUTO_DELIVERY_DAYS);
  return now >= assumed ? assumed : null;
}

export function returnUntil(row: OrderRow, now: Date): Date | null {
  const delivered = deliveryOf(row, now);
  const until = delivered && plusDays(delivered, RETURN_DAYS);
  return until && now < until && !row.returnAskedAt ? until : null;
}

export function statusOf(row: OrderRow, now: Date): ShopOrderStatus {
  if (row.cancelledAt) return 'cancelado';
  if (row.returnedAt) return 'devuelto';
  if (row.returnAskedAt) return 'devolucion';
  if (deliveryOf(row, now)) return 'entregado';
  return row.shippedAt ? 'enviado' : 'preparando';
}

/** La tienda ha dejado pasar su plazo: para enviar o para confirmar una devolución. */
export function overdue(row: OrderRow, now: Date): 'cancelar' | 'devolver' | null {
  const status = statusOf(row, now);
  if (status === 'preparando' && now >= shipBy(row)) return 'cancelar';
  const asked = status === 'devolucion' && row.returnAskedAt;
  return asked && now >= plusDays(asked, RETURN_LIMIT_DAYS) ? 'devolver' : null;
}

/** Entregado y sin poder devolverse ya: se ingresa a quien vende. */
export const payable = (row: OrderRow, now: Date) =>
  statusOf(row, now) === 'entregado' && !returnUntil(row, now);

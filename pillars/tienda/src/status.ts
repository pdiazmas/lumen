import {
  AUTO_DELIVERY_DAYS,
  CLAIM_AFTER_DAYS,
  CLAIM_LIMIT_DAYS,
  RETURN_ADDRESS_DAYS,
  RETURN_DAYS,
  RETURN_LIMIT_DAYS,
  RETURN_REMIND_DAYS,
  RETURN_SEND_DAYS,
  SHIP_LIMIT_DAYS,
  UPHELD_HOLD_DAYS,
  dayEnd,
  dayStart,
  nextWorkday,
  workDay,
  type ShopOrderStatus,
} from '@lumen/contracts';
import type { orders } from './schema';

export type OrderRow = typeof orders.$inferSelect;

export const DAY_MS = 86_400_000;
/** Los plazos duran días enteros, los de España: el último vale hasta que acaba. */
const plusDays = (from: Date, days: number) => dayEnd(workDay(from, days));

/** Lo que pagó quien compró por este pedido; si se cancela o se devuelve, vuelve entero. */
export const totalOf = (row: OrderRow) => row.subtotalCents + row.shippingCents;
/** Lo que cobra quien vende: productos y envío, sin las comisiones de LUMEN; nada si se devolvió. */
export const netOf = (row: OrderRow) =>
  row.cancelledAt || row.returnedAt
    ? 0
    : totalOf(row) - row.commissionCents - row.adCommissionCents;

/** Hasta cuándo puede salir: con festivos de por medio, lo prometido puede caer más tarde. */
export function shipBy({ createdAt, promisedBy }: OrderRow): Date {
  const limit = plusDays(createdAt, SHIP_LIMIT_DAYS);
  return promisedBy && promisedBy > limit ? promisedBy : limit;
}

/** El último día en que debería salir, si la tienda dijo que sale en esos días laborables. */
export function promisedDay(createdAt: Date, dispatchDays: number): Date {
  let day = workDay(createdAt);
  for (let left = dispatchDays; left > 0; left -= 1) day = nextWorkday(day);
  return dayEnd(day);
}

/** Cuándo llegó: lo que dijo quien compró o, si no dijo nada, pasado el plazo desde el envío. */
export function deliveryOf(row: OrderRow, now: Date): Date | null {
  // Se está reclamando que no llegó, o se devolvió por eso.
  if (row.claimedAt) return null;
  if (row.deliveredAt || !row.shippedAt) return row.deliveredAt;
  const assumed = plusDays(row.shippedAt, AUTO_DELIVERY_DAYS);
  return now >= assumed ? assumed : null;
}

/** Hasta cuándo dura el paso en el que está una devolución: el de quien compró o el de la tienda. */
function returnStep(row: OrderRow, askedAt: Date): Date {
  if (row.returnSentAt) return plusDays(row.returnSentAt, RETURN_LIMIT_DAYS);
  if (!row.returnable) return plusDays(askedAt, RETURN_ADDRESS_DAYS);
  const until = plusDays(askedAt, RETURN_SEND_DAYS);
  if (!row.returnAddressAt) return until;
  // Si la tienda cambia la dirección al final, queda tiempo para mandarlo a la nueva.
  const changed = plusDays(row.returnAddressAt, RETURN_REMIND_DAYS);
  return changed > until ? changed : until;
}

/** Cuándo se cerró una devolución que tenía a dónde mandarse y no se mandó: vuelve a estar entregado. */
export function returnLapsedAt(row: OrderRow, now: Date): Date | null {
  const { returnAskedAt, returnSentAt, returnedAt } = row;
  if (!returnAskedAt || returnSentAt || returnedAt || !row.returnable) return null;
  const until = returnStep(row, returnAskedAt);
  return now >= until ? until : null;
}

/** Quien compró dice que sí lo mandó: el equipo puede mirarlo mientras no se haya ingresado. */
export const canReview = (row: OrderRow, now: Date) =>
  !row.payoutId && !!returnLapsedAt(row, now) && now < payAt(row, now)!;

/** El equipo decidió y sigue en pie: al pedir después una devolución, lo que explicó se borra. */
export const isDecided = (row: OrderRow) => !!row.decidedAt && !!row.decisionText;

/**
 * Dar la razón a la tienda se corrige hasta el día en que cobra. Desde entonces no, aunque no conste
 * el ingreso: puede haberse hecho y haberse perdido la respuesta (R8A-02).
 */
export const canReopen = (row: OrderRow, now: Date) =>
  isDecided(row) &&
  !row.returnedAt &&
  !row.payoutId &&
  // Que pidiera devolverlo después confirma que lo tenía: ahí no hay nada que corregir.
  (!!row.upheldAt || !row.returnAskedAt) &&
  now < payAt(row, now)!;

export function statusOf(row: OrderRow, now: Date): ShopOrderStatus {
  if (row.cancelledAt) return 'cancelado';
  if (row.returnedAt) return 'devuelto';
  if (row.upheldAt || row.payoutId) return 'entregado';
  if (row.claimedAt) return 'incidencia';
  if (row.returnAskedAt && !returnLapsedAt(row, now)) return 'devolucion';
  if (deliveryOf(row, now)) return 'entregado';
  return row.shippedAt ? 'enviado' : 'preparando';
}

export function returnUntil(row: OrderRow, now: Date): Date | null {
  if (statusOf(row, now) !== 'entregado' || row.returnAskedAt || row.upheldAt) return null;
  const until = plusDays(deliveryOf(row, now)!, RETURN_DAYS);
  return now < until ? until : null;
}

/** De camino, desde cuándo se puede decir «No me ha llegado». */
export const claimFrom = (row: OrderRow, now: Date) =>
  statusOf(row, now) === 'enviado' ? dayStart(workDay(row.shippedAt!, CLAIM_AFTER_DAYS)) : null;

/** Se puede decir «No me ha llegado»: ya debería estar, o se dio por entregado sin confirmarlo. */
export function canClaim(row: OrderRow, now: Date): boolean {
  const from = claimFrom(row, now);
  if (from) return now >= from;
  return !row.deliveredAt && !!returnUntil(row, now);
}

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
      return returnStep(row, row.returnAskedAt!);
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

/** Cuándo se ingresará, si nadie reclama; nulo mientras no se sepa. */
export function payAt(row: OrderRow, now: Date): Date | null {
  if (row.payoutId) return row.settledAt;
  const status = statusOf(row, now);
  if (status === 'enviado') return plusDays(row.shippedAt!, AUTO_DELIVERY_DAYS + RETURN_DAYS);
  if (status !== 'entregado') return null;
  // Lo que decide el equipo se puede corregir unos días, y lo que caduca, revisar.
  const closed = row.upheldAt ?? returnLapsedAt(row, now);
  if (closed) return plusDays(closed, UPHELD_HOLD_DAYS);
  return returnUntil(row, now) ?? now;
}

/** Hasta cuándo puede pedir quien compró que se mire otra vez; nulo si no hay nada que mirar. */
export const reviewUntil = (row: OrderRow, now: Date): Date | null =>
  canReopen(row, now) || canReview(row, now) ? payAt(row, now) : null;

/** Entregado y sin poder devolverse ya: se ingresa a quien vende. */
export const payable = (row: OrderRow, now: Date) =>
  statusOf(row, now) === 'entregado' && payAt(row, now)! <= now;

/** Espera algo de la tienda: enviarlo, contestar, decir a dónde se devuelve o confirmar que ha llegado. */
export function waitsForShop(row: OrderRow, now: Date): boolean {
  const status = statusOf(row, now);
  if (status === 'preparando') return true;
  if (row.disputedAt) return false;
  return (
    status === 'incidencia' ||
    (status === 'devolucion' && (!!row.returnSentAt || !row.returnAddress))
  );
}

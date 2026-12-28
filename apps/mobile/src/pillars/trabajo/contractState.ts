import { hasShiftBegun, shiftLastDay, type WorkContract } from '@lumen/contracts';
import type { BadgeTone } from '@lumen/ui';
import { workToday } from './today';

export type ContractState =
  | 'owed'
  | 'awaiting'
  | 'lost'
  | 'pending'
  | 'signed'
  | 'paid'
  | 'cancelled'
  | 'refused'
  | 'expired'
  | 'released'
  | 'ended';

export const STATE_TONE: Record<ContractState, BadgeTone> = {
  pending: 'warning',
  signed: 'success',
  paid: 'success',
  owed: 'warning',
  awaiting: 'warning',
  lost: 'neutral',
  cancelled: 'neutral',
  refused: 'neutral',
  expired: 'neutral',
  released: 'neutral',
  ended: 'neutral',
};

/** El último día en que se trabaja: el turno de noche acaba al siguiente. */
const lastDay = (contract: WorkContract) => shiftLastDay(contract.startsOn, shiftOf(contract));

/** En qué punto está el contrato: manda lo último que le ha pasado. */
export function stateOf(contract: WorkContract): ContractState {
  if (contract.cancelled) {
    // Firmado por las dos partes, solo lo deja sin efecto la persona: renunció o aceptó la petición.
    if (contract.workerSignedAt) return 'released';
    return contract.cancelled.by === 'trabajador' ? 'refused' : 'cancelled';
  }
  if (contract.paidAt) return 'paid';
  if (contract.expired) return 'expired';
  if (!contract.workerSignedAt) return 'pending';
  if (contract.endsOn && contract.endsOn < workToday()) return 'ended';
  // Sin cuenta en LUMEN ya no hay a quién pagar desde aquí, y un puesto fijo no se paga por turnos.
  if (contract.totalCents === null || contract.workerGone) return 'signed';
  // La empresa puede pagar desde el mismo día; a quien trabaja se le debe cuando el día ha pasado.
  if (contract.side === 'empresa') return contract.startsOn <= workToday() ? 'owed' : 'signed';
  if (contract.companyGone) return 'lost';
  return lastDay(contract) < workToday() ? 'awaiting' : 'signed';
}

/** El turno tal como se firmó: las horas del contrato mandan sobre las de la oferta. */
export const shiftOf = ({ shiftPlan, hours }: WorkContract) =>
  shiftPlan && { ...shiftPlan, hours: hours ?? shiftPlan.hours };

/** Las horas que se pagan: las que acordaron después o, si no, las firmadas. */
export const paidHours = ({ workedHours, hours }: WorkContract) => workedHours ?? hours ?? 0;

/**
 * Desde que empieza el turno y hasta que se paga, las dos partes hablan de las horas (TRA-27): si solo
 * las viera una, la otra no podría contestar y el turno no se podría pagar.
 */
export const canAgreeHours = (contract: WorkContract) =>
  contract.totalCents !== null &&
  !contract.workerGone &&
  ['signed', 'owed', 'awaiting'].includes(stateOf(contract)) &&
  hasShiftBegun(contract.startsOn, contract.shiftPlan, new Date());

/** Turnos que la empresa ya puede pagar: van por delante de todo lo demás. */
export const isOwed = (contract: WorkContract) => stateOf(contract) === 'owed';

/** Firmado y todavía por llegar: es a lo que hay que presentarse. */
export const isUpcoming = (contract: WorkContract) =>
  stateOf(contract) === 'signed' && lastDay(contract) >= workToday();

/** Se valora lo trabajado: desde el día en que empieza y una sola vez. */
export const isRateable = (contract: WorkContract) =>
  Boolean(contract.workerSignedAt) &&
  !contract.cancelled &&
  contract.startsOn <= workToday() &&
  contract.myRating === null;

const FINISHED: ContractState[] = [
  'paid',
  'cancelled',
  'refused',
  'expired',
  'released',
  'ended',
  'lost',
];
/** Un turno pagado sigue a la vista estos días si falta valorarlo: plegado, no se valoraba nunca. */
const RATING_DAYS = 14;

/** Contratos en los que ya no queda nada por hacer. */
export function isFinished(contract: WorkContract): boolean {
  if (!FINISHED.includes(stateOf(contract))) return false;
  return !isRateable(contract) || contract.startsOn < workToday(-RATING_DAYS);
}

/**
 * Cómo se puede dejar sin efecto ahora mismo, si se puede (D-239). Sin firmar, la persona lo rechaza
 * y la empresa lo anula. Firmado, la persona renuncia antes del día o acepta la petición de la
 * empresa, que por su cuenta solo puede pedirlo.
 */
export function wayOut(
  contract: WorkContract,
): 'refuse' | 'void' | 'renounce' | 'accept' | 'ask' | null {
  const state = stateOf(contract);
  const worker = contract.side === 'trabajador';
  if (state === 'pending') return worker ? 'refuse' : 'void';
  if (state !== 'signed' && state !== 'owed' && state !== 'awaiting') return null;
  const ahead = contract.startsOn > workToday();
  if (worker) return contract.releaseAskedAt ? 'accept' : ahead ? 'renounce' : null;
  if (contract.releaseAskedAt || contract.workerGone) return null;
  return contract.period === 'hora' || ahead ? 'ask' : null;
}

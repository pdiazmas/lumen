import type { WorkContract } from '@lumen/contracts';
import type { BadgeTone } from '@lumen/ui';
import { dayFromToday } from '@/shell/calendarDay';

export type ContractState =
  'owed' | 'pending' | 'signed' | 'paid' | 'cancelled' | 'refused' | 'expired' | 'released';

export const STATE_TONE: Record<ContractState, BadgeTone> = {
  pending: 'warning',
  signed: 'success',
  paid: 'success',
  owed: 'warning',
  cancelled: 'neutral',
  refused: 'neutral',
  expired: 'neutral',
  released: 'neutral',
};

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
  // Un turno hecho y sin pagar no es lo mismo que uno por venir. A quien trabajó se le dice «Firmado».
  const due =
    contract.side === 'empresa' &&
    contract.totalCents !== null &&
    // Sin cuenta en LUMEN ya no hay a quién pagar desde aquí.
    !contract.workerGone &&
    contract.startsOn <= dayFromToday(0);
  return due ? 'owed' : 'signed';
}

/** Turnos que la empresa ya puede pagar: van por delante de todo lo demás. */
export const isOwed = (contract: WorkContract) => stateOf(contract) === 'owed';

/** Se valora lo trabajado: desde el día en que empieza y una sola vez. */
export const isRateable = (contract: WorkContract) =>
  Boolean(contract.workerSignedAt) &&
  !contract.cancelled &&
  contract.startsOn <= dayFromToday(0) &&
  contract.myRating === null;

const FINISHED: ContractState[] = ['paid', 'cancelled', 'refused', 'expired', 'released'];
/** Un turno pagado sigue a la vista estos días si falta valorarlo: plegado, no se valoraba nunca. */
const RATING_DAYS = 14;

/** Contratos en los que ya no queda nada por hacer. */
export function isFinished(contract: WorkContract): boolean {
  if (!FINISHED.includes(stateOf(contract))) return false;
  return !isRateable(contract) || contract.startsOn < dayFromToday(-RATING_DAYS);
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
  if (state !== 'signed' && state !== 'owed') return null;
  const ahead = contract.startsOn > dayFromToday(0);
  if (worker) return contract.releaseAskedAt ? 'accept' : ahead ? 'renounce' : null;
  if (contract.releaseAskedAt || contract.workerGone) return null;
  return contract.period === 'hora' || ahead ? 'ask' : null;
}

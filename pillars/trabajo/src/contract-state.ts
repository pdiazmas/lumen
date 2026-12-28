import { and, eq, gte, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { contracts } from './schema';

/** En qué punto está un contrato, dicho una sola vez para todas las consultas. */

const standing = isNull(contracts.cancelledAt);

/** Aún se puede rechazar o anular. */
export const unsigned = and(isNull(contracts.workerSignedAt), standing);

/** En pie y firmado por las dos partes. */
export const signed = and(isNotNull(contracts.workerSignedAt), standing);

/**
 * Firmado y sin haber trabajado nada. Incluye los de hoy: quien se va paga antes los turnos de hoy,
 * así que solo queda alguno si se firmó mientras se borraba la cuenta.
 */
export const notWorked = (today: string) =>
  and(signed, isNull(contracts.paidAt), gte(contracts.startsOn, today));

/** El último día del turno: el de noche acaba al siguiente. Sin horario, el mismo en que empieza. */
export const lastDay = sql<string>`to_char(${contracts.startsOn}::date + coalesce((${contracts.shiftPlan}->>'startsAt')::interval + make_interval(hours => coalesce(${contracts.hours}, (${contracts.shiftPlan}->>'hours')::int)) - interval '1 minute', interval '0'), 'YYYY-MM-DD')`;

/** Aún se puede firmar: el turno de noche, hasta el día en que acaba. */
export const signable = (today: string) => and(unsigned, gte(lastDay, today));
/** Se pasó su día sin que nadie lo firmara. */
export const lapsed = (today: string) => and(unsigned, lt(lastDay, today));

/** Las horas que se pagan: las que acordaron después o, si no, las firmadas. */
export const paidHours = (row: Pick<typeof contracts.$inferSelect, 'hours' | 'workedHours'>) =>
  row.workedHours ?? row.hours;

/** Lo que se cobra por el turno entero; un puesto fijo no se paga por turnos. */
export const shiftTotal = (
  row: Pick<typeof contracts.$inferSelect, 'period' | 'hours' | 'workedHours' | 'payCents'>,
) => {
  const hours = paidHours(row);
  return row.period === 'hora' && hours ? hours * row.payCents : null;
};

/** Turno firmado que nadie ha pagado; sin nombre, la persona ya no tiene cuenta donde cobrarlo. */
const unpaid = and(
  signed,
  eq(contracts.period, 'hora'),
  isNull(contracts.paidAt),
  ne(contracts.workerName, ''),
);
/** La empresa ya lo puede pagar: desde el mismo día. */
export const payable = (today: string) => and(unpaid, lte(contracts.startsOn, today));
/** El día ya pasó y sigue sin pagarse. */
export const overdue = (today: string) => and(unpaid, lt(lastDay, today));

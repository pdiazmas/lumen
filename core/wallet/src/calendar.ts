/**
 * El calendario del Banco: los días y los meses son los de España, no los de UTC. Un pago del día 1
 * a las 00:30 es del mes nuevo, también para el límite de la tarjeta y el resumen.
 */
const DAY_MS = 24 * 3600_000;
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Fecha y hora de España, `AAAA-MM-DD, HH:mm:ss`. */
const local = (date: Date) => parts.format(date);

/** Día `AAAA-MM-DD` en España. */
export const dayOf = (date: Date) => local(date).slice(0, 10);

/** Mes `AAAA-MM` en España. */
export const monthOf = (date: Date) => dayOf(date).slice(0, 7);

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export const addDays = (day: string, days: number) =>
  isoDay(new Date(Date.parse(day) + days * DAY_MS));

/** El siguiente día de lunes a viernes: cuándo llega una transferencia ordinaria. */
export function nextWorkday(day: string): string {
  const next = addDays(day, 1);
  const weekday = new Date(Date.parse(next)).getUTCDay();
  return weekday === 0 || weekday === 6 ? nextWorkday(next) : next;
}

/** El mes siguiente, en el día pedido o, si ese mes no lo tiene, en el último que haya. */
export function nextMonthDay(day: string, anchorDay: number): string {
  const [year, month] = day.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(year, month, Math.min(anchorDay, last))));
}

/** El instante en que empieza un día en España. El cambio de hora es de madrugada, nunca a las 0. */
export function startOfDay(day: string): Date {
  const midnightUtc = Date.parse(day);
  const offset = Date.parse(`${local(new Date(midnightUtc)).replace(', ', 'T')}Z`) - midnightUtc;
  return new Date(midnightUtc - offset);
}

/** Primer instante de un mes `AAAA-MM` y del siguiente. */
export function monthRange(month: string): { from: Date; to: Date } {
  const first = `${month}-01`;
  return { from: startOfDay(first), to: startOfDay(nextMonthDay(first, 1)) };
}

/** El menor identificador UUID v7 de un instante: con él se filtra por fecha sobre el índice de `id`. */
export function idFrom(date: Date): string {
  const hex = date.getTime().toString(16).padStart(12, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8)}-7000-8000-000000000000`;
}

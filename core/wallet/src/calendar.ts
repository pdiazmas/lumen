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

/** Los días fijos en que no hay transferencias ordinarias en la zona euro (calendario TARGET). */
const HOLIDAYS = new Set(['01-01', '05-01', '12-25', '12-26']);

/** El domingo de Pascua de un año, por el algoritmo gregoriano de Meeus. */
function easterOf(year: number): string {
  const century = Math.floor(year / 100);
  const rest = year % 100;
  const golden = year % 19;
  const correction = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const epact = (19 * golden + century - Math.floor(century / 4) - correction + 15) % 30;
  const weekday = (32 + 2 * (century % 4) + 2 * Math.floor(rest / 4) - epact - (rest % 4)) % 7;
  const late = Math.floor((golden + 11 * epact + 22 * weekday) / 451);
  const days = epact + weekday - 7 * late + 114;
  return isoDay(new Date(Date.UTC(year, Math.floor(days / 31) - 1, (days % 31) + 1)));
}

function isWorkday(day: string): boolean {
  const weekday = new Date(Date.parse(day)).getUTCDay();
  if (weekday === 0 || weekday === 6 || HOLIDAYS.has(day.slice(5))) return false;
  const easter = easterOf(Number(day.slice(0, 4)));
  // Viernes Santo y Lunes de Pascua.
  return day !== addDays(easter, -2) && day !== addDays(easter, 1);
}

/** El siguiente día hábil para los bancos: cuándo llega una transferencia ordinaria. */
export function nextWorkday(day: string): string {
  const next = addDays(day, 1);
  return isWorkday(next) ? next : nextWorkday(next);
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

/** El reloj de las empresas: un turno es de su día allí, mire quien mire y desde donde mire. */
const calendar = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día del calendario (`AAAA-MM-DD`) en ese reloj, desplazado los días que se pidan. */
export function workDay(now: Date, plusDays = 0): string {
  const parts = new Map(calendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return shiftDay(`${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`, plusDays);
}

/** El día que cae esos días después de otro. */
function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const HOUR_MS = 3_600_000;
const wall = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  dateStyle: 'short',
  timeStyle: 'short',
});

/** El momento en que ese reloj marca esa hora de ese día. */
function instantOf(day: string, time: string): number {
  const read = Date.parse(`${day}T${time}:00Z`);
  // En Madrid es una o dos horas más que en UTC: vale la que, leída allí, da la hora escrita.
  const summer = read - 2 * HOUR_MS;
  return wall.format(summer).endsWith(time) ? summer : read - HOUR_MS;
}

/** El primer instante de un día y el último, allí. */
export const dayStart = (day: string): Date => new Date(instantOf(day, '00:00'));
export const dayEnd = (day: string): Date => new Date(dayStart(shiftDay(day, 1)).getTime() - 1);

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
  return new Date(Date.UTC(year, Math.floor(days / 31) - 1, (days % 31) + 1))
    .toISOString()
    .slice(0, 10);
}

function isWorkday(day: string): boolean {
  const weekday = new Date(Date.parse(day)).getUTCDay();
  if (weekday === 0 || weekday === 6 || HOLIDAYS.has(day.slice(5))) return false;
  const easter = easterOf(Number(day.slice(0, 4)));
  // Viernes Santo y Lunes de Pascua.
  return day !== shiftDay(easter, -2) && day !== shiftDay(easter, 1);
}

/** El siguiente día laborable: cuándo llega una transferencia ordinaria o sale lo prometido así. */
export function nextWorkday(day: string): string {
  const next = shiftDay(day, 1);
  return isWorkday(next) ? next : nextWorkday(next);
}

/** Cuándo empieza y dura un turno. */
interface Shift {
  startsAt: string;
  hours: number;
}

/** De qué momento a cuál va un turno, en horas de verdad: la noche del cambio de hora también. */
export function shiftSpan(day: string, { startsAt, hours }: Shift): { from: number; to: number } {
  const from = instantOf(day, startsAt);
  return { from, to: from + hours * HOUR_MS };
}

/** La hora a la que se sale, `HH:MM`. */
export const shiftEnd = (day: string, shift: Shift): string =>
  wall.format(shiftSpan(day, shift).to).slice(-5);

/** El último día en que se trabaja: un turno de noche acaba al día siguiente. */
export const shiftLastDay = (day: string, shift?: Shift | null): string =>
  shift ? workDay(new Date(shiftSpan(day, shift).to - 1)) : day;

/** Si ya ha empezado; sin horario, desde que empieza el día. */
export const hasShiftBegun = (day: string, shift: Shift | null | undefined, now: Date): boolean =>
  shift ? shiftSpan(day, shift).from <= now.getTime() : day <= workDay(now);

/** Si ya ha acabado; sin horario, cuando acaba el día. */
export const isShiftOver = (day: string, shift: Shift | null | undefined, now: Date): boolean =>
  day < workDay(now) || Boolean(shift && shiftSpan(day, shift).to <= now.getTime());

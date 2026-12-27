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
  const date = new Date(`${parts.get('year')}-${parts.get('month')}-${parts.get('day')}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + plusDays);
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

/** Si ya ha acabado; sin horario, cuando acaba el día. */
export const isShiftOver = (day: string, shift: Shift | null | undefined, now: Date): boolean =>
  day < workDay(now) || Boolean(shift && shiftSpan(day, shift).to <= now.getTime());

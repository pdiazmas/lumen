/** Todos los restaurantes de prueba están en la misma zona horaria. */
const TIME_ZONE = 'Europe/Madrid';
export const DAY_MINUTES = 24 * 60;
const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** Días que se guardan las notas de un pedido o de una reserva, y a dónde se llevó. */
export const NOTES_KEPT_DAYS = 30;

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const two = (n: number) => String(n).padStart(2, '0');

/** `HH:MM` de unos minutos desde medianoche. */
export const clockText = (minutes: number) =>
  `${two(Math.floor((minutes % DAY_MINUTES) / 60))}:${two(minutes % 60)}`;

/** Minutos desde medianoche de un `HH:MM`. */
export const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Día (`AAAA-MM-DD`) y minutos desde medianoche en el reloj de los restaurantes. */
export interface LocalNow {
  day: string;
  minutes: number;
}

export function localNow(now: Date): LocalNow {
  const value = Object.fromEntries(parts.formatToParts(now).map((part) => [part.type, part.value]));
  return {
    day: `${value.year}-${value.month}-${value.day}`,
    minutes: Number(value.hour) * 60 + Number(value.minute),
  };
}

/** La medianoche con la que empezó el día de los restaurantes, también si ese día cambia la hora. */
export function startOfDay(now: Date): Date {
  const { day, minutes } = localNow(now);
  const guess = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS - minutes * MINUTE_MS);
  const there = localNow(guess);
  const off = there.day === day ? there.minutes : there.minutes - DAY_MINUTES;
  return new Date(guess.getTime() - off * MINUTE_MS);
}

/** El día que cae `days` días después de otro. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

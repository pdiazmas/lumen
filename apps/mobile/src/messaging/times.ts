import type { ChatContent } from '@lumen/contracts';

/** Un reloj mal puesto no ordena los mensajes ni alarga el plazo de edición: manda el del servidor. */
export const CLOCK_TOLERANCE_MS = 5 * 60_000;
/** Siempre igual escrita: las horas se ordenan como texto (SEC2-13). */
const utc = (time: string) => new Date(time).toISOString();
const trustedTime = (sentAt: string, serverTimestamp: string) =>
  Math.abs(Date.parse(sentAt) - Date.parse(serverTimestamp)) <= CLOCK_TOLERANCE_MS
    ? utc(sentAt)
    : serverTimestamp;

/** Cuándo se creó un id (UUIDv7), en milisegundos. */
export const uuidTime = (id: string) => parseInt(id.replace('-', '').slice(0, 12), 16);

/** Dos llamadas con menos tiempo que este entre ellas se han cruzado; con más, se vuelve a llamar. */
export const CROSSED_MS = 5_000;

/** La hora que dice quien lo hizo, sin adelantarse a la del servidor. */
const madeAt = (sentAt: string, serverTimestamp: string) =>
  Date.parse(sentAt) > Date.parse(serverTimestamp) + CLOCK_TOLERANCE_MS
    ? serverTimestamp
    : utc(sentAt);
/** Una llamada retenida por el camino no suena como si fuera de ahora: vale la hora más antigua. */
export const timeOf = ({ kind, sentAt }: ChatContent, serverTimestamp: string) =>
  kind === 'group' || kind === 'groupLeave' || kind === 'timer'
    ? madeAt(sentAt, serverTimestamp)
    : kind === 'call' && Date.parse(sentAt) < Date.parse(serverTimestamp)
      ? utc(sentAt)
      : trustedTime(sentAt, serverTimestamp);

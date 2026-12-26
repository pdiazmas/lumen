export const DAYS = ['today', 'yesterday', 'earlier'] as const;
export type Day = (typeof DAYS)[number];

/** Hoy, ayer o antes, según el día del móvil. */
export function dayOf(iso: string, now: Date): Day {
  // Ayer no siempre empezó 24 horas antes: dos días al año cambia la hora.
  const start = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).getTime();
  const at = new Date(iso).getTime();
  if (at >= start(0)) return 'today';
  return at >= start(-1) ? 'yesterday' : 'earlier';
}

/** Una lista con fecha partida en hoy, ayer y antes, sin los grupos vacíos. */
export function groupByDay<T>(items: T[], atOf: (item: T) => string, now = new Date()) {
  return DAYS.flatMap((day) => {
    const list = items.filter((item) => dayOf(atOf(item), now) === day);
    return list.length ? [{ day, list }] : [];
  });
}

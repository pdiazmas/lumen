export const DAYS = ['today', 'yesterday', 'earlier'] as const;
export type Day = (typeof DAYS)[number];

const DAY_MS = 86_400_000;

/** Hoy, ayer o antes, según el día del móvil. */
export function dayOf(iso: string, now: Date): Day {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = new Date(iso).getTime();
  if (at >= startOfToday) return 'today';
  return at >= startOfToday - DAY_MS ? 'yesterday' : 'earlier';
}

/** Una lista con fecha partida en hoy, ayer y antes, sin los grupos vacíos. */
export function groupByDay<T>(items: T[], atOf: (item: T) => string, now = new Date()) {
  return DAYS.flatMap((day) => {
    const list = items.filter((item) => dayOf(atOf(item), now) === day);
    return list.length ? [{ day, list }] : [];
  });
}

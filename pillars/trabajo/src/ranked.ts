import { and, desc, eq, gt, lt, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

/** Una lista por grupos: el 0 primero y, dentro de cada uno, lo último antes. */
export interface Ranking {
  rank: SQL<number>;
  id: PgColumn;
}

/** El número de grupo se escribe tal cual: como parámetro, Postgres no sabría de qué tipo es. */
export const rankOf = (expression: SQL): SQL<number> => sql`(${expression})`.mapWith(Number);

export const inOrder = ({ rank, id }: Ranking): SQL[] => [sql`${rank}`, desc(id)];

/** Lo que va detrás de `after`: el grupo y el último elemento de la página anterior. */
export function following({ rank, id }: Ranking, after?: string): SQL | undefined {
  if (!after) return undefined;
  const group = Number(after[0]);
  return or(gt(rank, group), and(eq(rank, group), lt(id, after.slice(2))));
}

/** Se lee uno de más para saber si hay otra página. */
export function pageOf<T extends { id: string }>(
  rows: { rank: number; row: T }[],
  size: number,
): { rows: T[]; next?: string } {
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    rows: page.map(({ row }) => row),
    ...(rows.length > size ? { next: `${last!.rank}_${last!.row.id}` } : {}),
  };
}

import { LumenError } from '@lumen/contracts';
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

export const PAGE_SIZE = 50;

/** Cursor opaco por fecha e id del último de la página anterior. */
export const encodeCursor = (createdAt: Date, id: string) => `${createdAt.toISOString()}_${id}`;

export function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = cursor.split('_');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) {
    throw new LumenError('VALIDATION_FAILED');
  }
  return { at, id: id! };
}

/** Condición y orden para paginar de lo más reciente a lo más antiguo. */
export function newestFirst(createdAt: PgColumn, id: PgColumn, cursor: string | undefined) {
  const after = decodeCursor(cursor);
  const where: SQL | undefined = after
    ? or(lt(createdAt, after.at), and(eq(createdAt, after.at), lt(id, after.id)))
    : undefined;
  return { where, orderBy: [desc(createdAt), desc(id)] as const };
}

/** Corta la página y calcula el cursor de la siguiente. */
export function pageOf<T>(
  rows: T[],
  key: (row: T) => { createdAt: Date; id: string },
): { rows: T[]; next: string | null } {
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  if (rows.length <= PAGE_SIZE || !last) return { rows: page, next: null };
  const { createdAt, id } = key(last);
  return { rows: page, next: encodeCursor(createdAt, id) };
}

/** Cursor por posición para las listas ordenadas por relevancia. */
export function decodeOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  if (!/^\d{1,4}$/.test(cursor)) throw new LumenError('VALIDATION_FAILED');
  return Number(cursor);
}

export function offsetPage<T>(items: T[], offset: number): { items: T[]; next: string | null } {
  const end = offset + PAGE_SIZE;
  return { items: items.slice(offset, end), next: end < items.length ? String(end) : null };
}

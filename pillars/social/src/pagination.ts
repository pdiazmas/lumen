import { LumenError } from '@lumen/contracts';
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

export const PAGE_SIZE = 50;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Cursor opaco por fecha e id del último de la página anterior. */
export const encodeCursor = (createdAt: Date, id: string) => `${createdAt.toISOString()}_${id}`;

export function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = cursor.split('_');
  const at = new Date(iso ?? '');
  if (!ISO.test(iso ?? '') || Number.isNaN(at.getTime()) || !UUID.test(id ?? '')) {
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
  size = PAGE_SIZE,
): { rows: T[]; next: string | null } {
  const page = rows.slice(0, size);
  const last = page.at(-1);
  if (rows.length <= size || !last) return { rows: page, next: null };
  const { createdAt, id } = key(last);
  return { rows: page, next: encodeCursor(createdAt, id) };
}

/** Dónde seguir en una lista ordenada por relevancia: qué lista y por qué posición. */
export function decodeRanked(cursor: string | undefined): { list: string | null; offset: number } {
  if (!cursor) return { list: null, offset: 0 };
  const [offset, list] = cursor.split('_');
  if (!/^\d{1,4}$/.test(offset!) || (list !== undefined && !UUID.test(list))) {
    throw new LumenError('VALIDATION_FAILED');
  }
  return { list: list ?? null, offset: Number(offset) };
}

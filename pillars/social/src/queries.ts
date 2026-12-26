import { LumenError } from '@lumen/contracts';
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SocialDb } from './context';
import { comments, posts } from './schema';

const FOREIGN_KEY_VIOLATION = '23503';

/**
 * `column` no es ninguna de estas cuentas. La lista viaja como un solo valor: con un parámetro por
 * cuenta, Postgres rechaza la consulta al pasar de 65.535.
 */
export const noneOf = (column: PgColumn, ids: string[]): SQL =>
  sql`${column} <> all(${sql.param(ids)}::uuid[])`;

/** `column` es una publicación de `authorId`. */
export const postsOf = (db: SocialDb, column: PgColumn, authorId: string) =>
  inArray(column, db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, authorId)));

/**
 * Comentarios que ve quien mira: los suyos siempre; los de otros, sin los de cuentas que no ve, y
 * los ocultos o retirados solo quien publicó. Sin unir con las publicaciones: contarlos en el feed
 * recorría las dos tablas enteras.
 */
export const readableComments = (db: SocialDb, viewerId: string, unseen: string[]): SQL =>
  or(
    eq(comments.authorId, viewerId),
    and(
      noneOf(comments.authorId, unseen),
      or(
        and(eq(comments.hidden, false), isNull(comments.removedAt)),
        postsOf(db, comments.postId, viewerId),
      ),
    ),
  )!;

/** Se borró justo mientras se guardaba algo sobre ella: es lo mismo que no encontrarla. */
export const orGone = (error: unknown): never => {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  if ((cause?.code ?? code) === FOREIGN_KEY_VIOLATION) throw new LumenError('NOT_FOUND');
  throw error;
};

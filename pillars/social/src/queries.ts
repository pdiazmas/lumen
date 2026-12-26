import { and, eq, inArray, isNull, notInArray, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SocialDb } from './context';
import { comments, posts } from './schema';

/** `column` es una publicación de `authorId`. */
export const postsOf = (db: SocialDb, column: PgColumn, authorId: string) =>
  inArray(column, db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, authorId)));

/**
 * Comentarios que ve quien mira, en una consulta unida a su publicación: los suyos siempre; los de
 * otros, sin los de cuentas bloqueadas, y los ocultos o retirados solo quien publicó.
 */
export const readableComments = (viewerId: string, blocked: string[]): SQL =>
  or(
    eq(comments.authorId, viewerId),
    and(
      notInArray(comments.authorId, blocked),
      or(and(eq(comments.hidden, false), isNull(comments.removedAt)), eq(posts.authorId, viewerId)),
    ),
  )!;

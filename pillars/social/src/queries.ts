import { and, eq, inArray, isNull, notInArray, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SocialDb } from './context';
import { comments, posts } from './schema';

/** `column` es una publicación de `authorId`. */
export const postsOf = (db: SocialDb, column: PgColumn, authorId: string) =>
  inArray(column, db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, authorId)));

/** A la vista de los demás: ni archivada por su autora ni retirada por moderación. */
export const shown = (): SQL => and(eq(posts.archived, false), isNull(posts.removedAt))!;

/**
 * Comentarios que ve quien mira, en una consulta unida a su publicación: los suyos siempre; los de
 * otros, sin los retirados ni los de cuentas bloqueadas, y los ocultos solo la autora del post.
 */
export const readableComments = (viewerId: string, blocked: string[]): SQL =>
  or(
    eq(comments.authorId, viewerId),
    and(
      isNull(comments.removedAt),
      notInArray(comments.authorId, blocked),
      or(eq(comments.hidden, false), eq(posts.authorId, viewerId)),
    ),
  )!;

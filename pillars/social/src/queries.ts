import { eq, inArray } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { SocialDb } from './context';
import { posts } from './schema';

/** `column` es una publicación de `authorId`. */
export const postsOf = (db: SocialDb, column: PgColumn, authorId: string) =>
  inArray(column, db.select({ id: posts.id }).from(posts).where(eq(posts.authorId, authorId)));

import { and, count, eq, inArray, type SQL } from 'drizzle-orm';
import type { SocialDb } from './context';
import { comments, likes, posts, saves } from './schema';

const toMap = (rows: { id: string; n: number }[]) => new Map(rows.map((r) => [r.id, r.n]));

/** Me gusta o guardados de cada publicación. */
export async function countPerPost(
  db: SocialDb,
  kind: 'likes' | 'saves',
  postIds: string[],
): Promise<Map<string, number>> {
  const table = { likes, saves }[kind];
  return toMap(
    await db
      .select({ id: table.postId, n: count() })
      .from(table)
      .where(inArray(table.postId, postIds))
      .groupBy(table.postId),
  );
}

/** Comentarios de cada publicación que ve quien mira (`readableComments`). */
export async function countComments(
  db: SocialDb,
  postIds: string[],
  readable: SQL,
): Promise<Map<string, number>> {
  return toMap(
    await db
      .select({ id: comments.postId, n: count() })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      .where(and(inArray(comments.postId, postIds), readable))
      .groupBy(comments.postId),
  );
}

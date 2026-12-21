import { count, inArray } from 'drizzle-orm';
import type { SocialDb } from './context';
import { comments, likes } from './schema';

/** Me gusta o comentarios de cada publicación. */
export async function countPerPost(
  db: SocialDb,
  kind: 'likes' | 'comments',
  postIds: string[],
): Promise<Map<string, number>> {
  const table = kind === 'likes' ? likes : comments;
  const rows = await db
    .select({ id: table.postId, n: count() })
    .from(table)
    .where(inArray(table.postId, postIds))
    .groupBy(table.postId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

import { count, inArray } from 'drizzle-orm';
import type { SocialDb } from './context';
import { comments, likes, saves } from './schema';

/** Me gusta, comentarios o guardados de cada publicación. */
export async function countPerPost(
  db: SocialDb,
  kind: 'likes' | 'comments' | 'saves',
  postIds: string[],
): Promise<Map<string, number>> {
  const table = { likes, comments, saves }[kind];
  const rows = await db
    .select({ id: table.postId, n: count() })
    .from(table)
    .where(inArray(table.postId, postIds))
    .groupBy(table.postId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

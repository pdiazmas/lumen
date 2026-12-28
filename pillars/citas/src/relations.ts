import { and, eq, gte, inArray, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CitasDb } from './context';
import { endedMatches, likes, passes, profiles } from './schema';

/** Los likes entre dos personas, en los dos sentidos. */
export const between = (a: string, b: string) =>
  or(
    and(eq(likes.likerId, a), eq(likes.targetId, b)),
    and(eq(likes.likerId, b), eq(likes.targetId, a)),
  );

/** El match que se acabó entre dos personas, apuntado para cada una. */
export const endedBetween = (a: string, b: string) =>
  or(
    and(eq(endedMatches.accountId, a), eq(endedMatches.otherId, b)),
    and(eq(endedMatches.accountId, b), eq(endedMatches.otherId, a)),
  );

/** Lo que se recuerda un match terminado, para poder denunciar a quien ya no se ve. */
const ENDED_MS = 30 * 24 * 3600_000;
export const endedLimit = (now: Date) => new Date(now.getTime() - ENDED_MS);
/** Los matches de una persona que se acabaron hace menos de ese plazo. */
export const recentlyEnded = (accountId: string, now: Date) =>
  and(eq(endedMatches.accountId, accountId), gte(endedMatches.endedAt, endedLimit(now)));

/** Los likes dados o recibidos por una persona. */
export const involving = (accountId: string) =>
  or(eq(likes.likerId, accountId), eq(likes.targetId, accountId));

/** El otro like de un match. */
export const theirs = alias(likes, 'theirs');
export const isMutual = and(eq(theirs.likerId, likes.targetId), eq(theirs.targetId, likes.likerId));

/** Borra estos likes y apunta los matches que se acaban con ellos, para poder denunciar después. */
export async function endLikes(tx: CitasDb, which: SQL | undefined, endedAt: Date): Promise<void> {
  // Sin traerlos: con miles de matches no cabrían en una consulta como valores sueltos.
  await tx
    .insert(endedMatches)
    .select(
      tx
        .select({
          accountId: likes.likerId,
          otherId: likes.targetId,
          endedAt: sql`${endedAt.toISOString()}::timestamptz`.as('ended_at'),
        })
        .from(likes)
        .innerJoin(theirs, isMutual)
        .where(which),
    )
    .onConflictDoUpdate({
      target: [endedMatches.accountId, endedMatches.otherId],
      set: { endedAt: sql`excluded.ended_at` },
    });
  await tx.delete(likes).where(which);
}

/** Aparta para siempre a una persona de estas otras, en los dos sentidos. */
export async function part(
  tx: CitasDb,
  accountId: string,
  others: string[],
  createdAt: Date,
): Promise<void> {
  if (!others.length) return;
  const rows = others.flatMap((other) => [
    { passerId: accountId, targetId: other, separated: true, createdAt },
    { passerId: other, targetId: accountId, separated: true, createdAt },
  ]);
  // Siempre en el mismo orden: si las dos se apartan a la vez, una espera a la otra y no se bloquean.
  const key = (row: (typeof rows)[number]) => row.passerId + row.targetId;
  rows.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  await tx
    .insert(passes)
    .values(rows)
    .onConflictDoUpdate({
      target: [passes.passerId, passes.targetId],
      set: { separated: true },
    });
}

/** Subconsultas con los perfiles a los que `accountId` ya dio like o pasó. */
export const answeredBy = (
  db: CitasDb,
  accountId: string,
): { liked: SQLWrapper; passed: SQLWrapper } => ({
  liked: db.select({ id: likes.targetId }).from(likes).where(eq(likes.likerId, accountId)),
  passed: db.select({ id: passes.targetId }).from(passes).where(eq(passes.passerId, accountId)),
});

export interface Relation {
  /** `a` ha dado like a `b`. */
  liked: boolean;
  /** `b` ha dado like a `a`. */
  likedBack: boolean;
  /** Match deshecho o denuncia: no vuelven a cruzarse. */
  separated: boolean;
}

/** Qué hay entre dos personas, visto desde `a`. */
export async function relationBetween(db: CitasDb, a: string, b: string): Promise<Relation> {
  const given = await db.select({ likerId: likes.likerId }).from(likes).where(between(a, b));
  const [parted] = await db
    .select({ passerId: passes.passerId })
    .from(passes)
    .where(and(eq(passes.passerId, a), eq(passes.targetId, b), eq(passes.separated, true)));
  return {
    liked: given.some((like) => like.likerId === a),
    likedBack: given.some((like) => like.likerId === b),
    separated: !!parted,
  };
}

/**
 * Bloquea los perfiles de las dos personas hasta el final de la transacción, siempre en el mismo
 * orden: un like, un descarte y una separación a la vez se hacen uno detrás de otro. Devuelve los
 * que existen.
 */
export async function lockProfiles(tx: CitasDb, a: string, b: string): Promise<Set<string>> {
  const rows = await tx
    .select({ accountId: profiles.accountId })
    .from(profiles)
    .where(inArray(profiles.accountId, [a, b]))
    .orderBy(profiles.accountId)
    .for('update');
  return new Set(rows.map((row) => row.accountId));
}

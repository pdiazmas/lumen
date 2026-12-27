import { uuidv7 } from '@lumen/crypto';
import { eq } from 'drizzle-orm';
import type { CitasDb } from './context';
import { likeUses, superlikeUses } from './schema';
import type { Spent } from './traces';

async function datesOf(db: CitasDb, table: typeof likeUses, accountId: string): Promise<string[]> {
  const rows = await db
    .select({ usedAt: table.usedAt })
    .from(table)
    .where(eq(table.accountId, accountId));
  return rows.map(({ usedAt }) => usedAt.toISOString());
}

/** Lo gastado de los topes por una cuenta que se borra: volver no da otros (FIN-03). */
export async function spentBy(db: CitasDb, accountId: string): Promise<Spent> {
  return {
    likes: await datesOf(db, likeUses, accountId),
    superlikes: await datesOf(db, superlikeUses, accountId),
  };
}

/** Lo apunta en la cuenta con la que vuelve, sin repetir lo que ya trajo con otro contacto. */
export async function giveBack(db: CitasDb, accountId: string, spent: Spent): Promise<void> {
  for (const [table, dates] of [
    [likeUses, spent.likes],
    [superlikeUses, spent.superlikes],
  ] as const) {
    const known = new Set(await datesOf(db, table, accountId));
    const uses = dates
      .filter((date) => !known.has(date))
      .map((date) => ({ id: uuidv7(), accountId, usedAt: new Date(date) }));
    if (uses.length) await db.insert(table).values(uses);
  }
}

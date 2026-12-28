import { and, eq, inArray, sql } from 'drizzle-orm';
import type { IdentityContext } from './context';
import type { IdentityTx } from './db';
import { contacts, invitations, removedContacts, subscriptions, usedPerks } from './schema';

type Db = IdentityContext['db'] | IdentityTx;
export type Perk = 'trial' | 'invitation';

/** Huellas de los contactos de una cuenta, también los quitados hace poco: cambiarlos no la hace nueva. */
async function digestsOf(db: Db, accountId: string): Promise<string[]> {
  const rows = await Promise.all(
    [contacts, removedContacts].map((table) =>
      db.select({ digest: table.digest }).from(table).where(eq(table.accountId, accountId)),
    ),
  );
  return [...new Set(rows.flat().map(({ digest }) => digest))];
}

/** Si esta persona ya lo usó con una cuenta que borró en el último año. */
export async function perkUsed(ctx: IdentityContext, accountId: string, perk: Perk) {
  const digests = await digestsOf(ctx.db, accountId);
  if (!digests.length) return false;
  const [used] = await ctx.db
    .select({ digest: usedPerks.digest })
    .from(usedPerks)
    .where(and(inArray(usedPerks.digest, digests), eq(usedPerks[perk], true)))
    .limit(1);
  return !!used;
}

/** Al borrar la cuenta: qué ha usado ya de lo que se da una vez por persona. Si nada, nada se guarda. */
export async function keepUsedPerks(tx: IdentityTx, accountId: string, deletedAt: Date) {
  const [plan] = await tx
    .select({ trialEndsAt: subscriptions.trialEndsAt })
    .from(subscriptions)
    .where(eq(subscriptions.accountId, accountId));
  const [invited] = await tx
    .select({ id: invitations.inviteeId })
    .from(invitations)
    .where(eq(invitations.inviteeId, accountId));
  const used = { trial: !!plan?.trialEndsAt, invitation: !!invited };
  if (!used.trial && !used.invitation) return;
  const digests = await digestsOf(tx, accountId);
  if (!digests.length) return;
  await tx
    .insert(usedPerks)
    .values(digests.map((digest) => ({ digest, ...used, deletedAt })))
    .onConflictDoUpdate({
      target: usedPerks.digest,
      set: {
        trial: sql`${usedPerks.trial} or excluded.trial`,
        invitation: sql`${usedPerks.invitation} or excluded.invitation`,
        deletedAt,
      },
    });
}

import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import { openContact, type AccountRow } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import type { IdentityTx } from './db';
import { contacts, removedContacts } from './schema';

const DAY = 24 * 3600;

/** Lo que puede tardar en deshacerse un cambio de contacto que hizo un ladrón (NUC-14). */
export const CONTACT_UNDO_DAYS = 30;

type ContactRow = typeof contacts.$inferSelect;

/** Desde cuándo un cambio de contacto cuenta como reciente. El alta no es un cambio. */
const undoSince = (account: Pick<AccountRow, 'createdAt'>, from: Date) =>
  new Date(
    Math.max(account.createdAt.getTime(), addSeconds(from, -CONTACT_UNDO_DAYS * DAY).getTime()),
  );

/** Quita un contacto y lo recuerda un tiempo, por si hay que volver a él. */
export async function dropContact(tx: IdentityTx, row: ContactRow, now: Date): Promise<void> {
  await tx.delete(contacts).where(eq(contacts.digest, row.digest));
  const { digest, accountId, channel, sealedValue, createdAt } = row;
  await tx.insert(removedContacts).values({
    id: uuidv7(now.getTime()),
    digest,
    accountId,
    channel,
    sealedValue,
    addedAt: createdAt,
    removedAt: now,
  });
}

/** Los contactos quitados el mes antes de `from`, descifrados: a ellos también se les avisa. */
export async function recentlyRemoved(ctx: IdentityContext, accountId: string, from: Date) {
  const since = addSeconds(from, -CONTACT_UNDO_DAYS * DAY);
  const rows = await ctx.db
    .select()
    .from(removedContacts)
    .where(and(eq(removedContacts.accountId, accountId), gt(removedContacts.removedAt, since)));
  return rows.map((row) => openContact(ctx, { ...row, createdAt: row.addedAt }));
}

/**
 * Si en el mes antes de `from`, o después, se ha añadido, cambiado o quitado algún contacto, y
 * cuáles siguen siendo los de antes.
 */
export async function contactChanges(
  ctx: IdentityContext,
  account: AccountRow,
  from: Date,
): Promise<{ changed: boolean; settled: string[] }> {
  const since = undoSince(account, from);
  const [own, removed] = await Promise.all([
    ctx.db
      .select({ digest: contacts.digest, createdAt: contacts.createdAt })
      .from(contacts)
      .where(eq(contacts.accountId, account.id)),
    ctx.db
      .select({ digest: removedContacts.digest })
      .from(removedContacts)
      .where(and(eq(removedContacts.accountId, account.id), gt(removedContacts.removedAt, since)))
      .limit(1),
  ]);
  const settled = own.filter((c) => c.createdAt <= since).map((c) => c.digest);
  return { changed: settled.length < own.length || removed.length > 0, settled };
}

/**
 * Deja los contactos como estaban un mes antes de pedir la recuperación (o en el alta): fuera los
 * que se han añadido desde entonces, y de vuelta los que se quitaron, salvo los que ya son de otra
 * cuenta. Puede no quedar ninguno: mejor pedir uno nuevo a quien recupera que dejar el del ladrón.
 * Devuelve los que salen, para avisarles.
 */
export async function undoContactChanges(
  tx: IdentityTx,
  account: AccountRow,
  requestedAt: Date,
): Promise<ContactRow[]> {
  const since = undoSince(account, requestedAt);
  const ofAccount = eq(removedContacts.accountId, account.id);
  const added = await tx
    .delete(contacts)
    .where(and(eq(contacts.accountId, account.id), gt(contacts.createdAt, since)))
    .returning();
  const before = await tx
    .select()
    .from(removedContacts)
    .where(
      and(ofAccount, lte(removedContacts.addedAt, since), gt(removedContacts.removedAt, since)),
    );
  if (before.length)
    await tx
      .insert(contacts)
      .values(
        before.map(({ digest, accountId, channel, sealedValue, addedAt }) => ({
          digest,
          accountId,
          channel,
          sealedValue,
          createdAt: addedAt,
        })),
      )
      .onConflictDoNothing();
  await tx.delete(removedContacts).where(ofAccount);
  return added.filter((row) => !before.some((old) => old.digest === row.digest));
}

import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, inArray, lte, ne } from 'drizzle-orm';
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

/** Los contactos quitados hace poco, descifrados: a ellos también se les avisa. */
export async function recentlyRemoved(ctx: IdentityContext, accountId: string) {
  const since = addSeconds(ctx.clock.now(), -CONTACT_UNDO_DAYS * DAY);
  const rows = await ctx.db
    .select()
    .from(removedContacts)
    .where(and(eq(removedContacts.accountId, accountId), gt(removedContacts.removedAt, since)));
  return rows.map((row) => openContact(ctx, { ...row, createdAt: row.addedAt }));
}

/** Si hace poco se ha añadido, cambiado o quitado algún contacto. */
export async function contactsChanged(ctx: IdentityContext, account: AccountRow): Promise<boolean> {
  const since = undoSince(account, ctx.clock.now());
  const [added, removed] = await Promise.all([
    ctx.db
      .select({ digest: contacts.digest })
      .from(contacts)
      .where(and(eq(contacts.accountId, account.id), gt(contacts.createdAt, since)))
      .limit(1),
    ctx.db
      .select({ digest: removedContacts.digest })
      .from(removedContacts)
      .where(and(eq(removedContacts.accountId, account.id), gt(removedContacts.removedAt, since)))
      .limit(1),
  ]);
  return added.length + removed.length > 0;
}

/**
 * Deja los contactos como estaban un mes antes de pedir la recuperación (o en el alta): fuera los
 * que se han añadido desde entonces, y de vuelta los que se quitaron. Si no quedara ninguno, porque
 * el de antes ya es de otra cuenta, no se toca nada.
 */
export async function undoContactChanges(
  tx: IdentityTx,
  account: AccountRow,
  requestedAt: Date,
): Promise<void> {
  const since = undoSince(account, requestedAt);
  const ofAccount = eq(contacts.accountId, account.id);
  const kept = await tx
    .select({ digest: contacts.digest })
    .from(contacts)
    .where(and(ofAccount, lte(contacts.createdAt, since)));
  const before = await tx
    .select()
    .from(removedContacts)
    .where(
      and(
        eq(removedContacts.accountId, account.id),
        lte(removedContacts.addedAt, since),
        gt(removedContacts.removedAt, since),
      ),
    );
  const taken = before.length
    ? await tx
        .select({ digest: contacts.digest })
        .from(contacts)
        .where(
          and(
            ne(contacts.accountId, account.id),
            inArray(
              contacts.digest,
              before.map((c) => c.digest),
            ),
          ),
        )
    : [];
  const back = before.filter((c) => !taken.some((other) => other.digest === c.digest));
  if (kept.length + back.length === 0) return;
  await tx.delete(contacts).where(and(ofAccount, gt(contacts.createdAt, since)));
  if (back.length)
    await tx.insert(contacts).values(
      back.map(({ digest, accountId, channel, sealedValue, addedAt }) => ({
        digest,
        accountId,
        channel,
        sealedValue,
        createdAt: addedAt,
      })),
    );
  await tx.delete(removedContacts).where(eq(removedContacts.accountId, account.id));
}

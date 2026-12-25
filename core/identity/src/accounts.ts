import { LumenError, type Account, type Locale } from '@lumen/contracts';
import { and, count, eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { accounts, contacts, passkeys, secondFactors } from './schema';
import { unseal } from './sealing';

export type AccountRow = typeof accounts.$inferSelect;

export async function findAccount(ctx: IdentityContext, accountId: string): Promise<AccountRow> {
  const [row] = await ctx.db.select().from(accounts).where(eq(accounts.id, accountId));
  if (!row) throw new LumenError('NOT_FOUND');
  return row;
}

/** Vista pública de la cuenta para su dueño. */
export async function describeAccount(ctx: IdentityContext, accountId: string): Promise<Account> {
  const row = await findAccount(ctx, accountId);
  const [factor] = await ctx.db
    .select({ accountId: secondFactors.accountId })
    .from(secondFactors)
    .where(eq(secondFactors.accountId, accountId));
  const [{ value: passkeyCount } = { value: 0 }] = await ctx.db
    .select({ value: count() })
    .from(passkeys)
    .where(and(eq(passkeys.accountId, accountId)));
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    status: row.status,
    frozenAt: row.frozenAt?.toISOString() ?? null,
    verified: row.verification === 'approved',
    verification: row.verification,
    secondFactor: Boolean(factor),
    passkeys: passkeyCount,
  };
}

export function assertActive(account: AccountRow) {
  if (account.status === 'frozen') throw new LumenError('ACCOUNT_FROZEN');
}

/** Teléfonos y emails de la cuenta, descifrados. Solo para su dueño o para avisarle. */
export async function accountContacts(ctx: IdentityContext, accountId: string) {
  const rows = await ctx.db.select().from(contacts).where(eq(contacts.accountId, accountId));
  return rows.map((c) => ({
    channel: c.channel,
    value: unseal(ctx.keys, `contact:${accountId}`, c.sealedValue),
    addedAt: c.createdAt,
  }));
}

/** Escribe a la persona por todos sus contactos. */
export async function tellOwner(
  ctx: IdentityContext,
  accountId: string,
  template: string,
  vars: Record<string, string> = {},
  language?: Locale,
): Promise<void> {
  const sent = await Promise.allSettled(
    (await accountContacts(ctx, accountId)).map(({ channel, value }) =>
      ctx.sender.send(
        { channel: channel === 'phone' ? 'sms' : 'email', address: value, language },
        template,
        vars,
      ),
    ),
  );
  // Con que llegue por uno, se ha enterado.
  const failed = sent.find((result) => result.status === 'rejected');
  if (failed && !sent.some((result) => result.status === 'fulfilled')) throw failed.reason;
}

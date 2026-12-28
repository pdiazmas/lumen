import {
  CURRENT_TERMS_VERSION,
  LumenError,
  TERMS_REQUIRED_SINCE,
  type Account,
  type Locale,
} from '@lumen/contracts';
import { and, count, eq, ne } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { accounts, consents, contacts, passkeys, secondFactors } from './schema';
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
    status: row.moderation === 'cerrada' ? 'closed' : row.status,
    frozenAt: row.frozenAt?.toISOString() ?? null,
    verified: row.verification === 'approved',
    verification: row.verification,
    secondFactor: Boolean(factor),
    passkeys: passkeyCount,
    ...(row.termsVersion < TERMS_REQUIRED_SINCE ? { termsPending: true as const } : {}),
  };
}

/** Acepta los Términos vigentes tras un cambio importante; queda en el historial (NUC-23). */
export async function acceptTerms(
  ctx: IdentityContext,
  accountId: string,
  version: string,
): Promise<void> {
  // La app enseña las condiciones que lleva dentro: si son otras, no puede aceptar las de hoy.
  if (version !== CURRENT_TERMS_VERSION) throw new LumenError('APP_OUTDATED');
  await ctx.db.transaction(async (tx) => {
    const [changed] = await tx
      .update(accounts)
      .set({ termsVersion: version })
      .where(and(eq(accounts.id, accountId), ne(accounts.termsVersion, version)))
      .returning({ id: accounts.id });
    if (!changed) return;
    await tx.insert(consents).values({
      accountId,
      purpose: 'terms',
      granted: true,
      version,
      decidedAt: ctx.clock.now(),
    });
  });
}

export function assertActive(account: AccountRow) {
  if (account.status === 'frozen') throw new LumenError('ACCOUNT_FROZEN');
}

/** Un contacto guardado, descifrado. */
export const openContact = (
  ctx: IdentityContext,
  row: Pick<typeof contacts.$inferSelect, 'accountId' | 'channel' | 'sealedValue' | 'createdAt'>,
) => ({
  channel: row.channel,
  value: unseal(ctx.keys, `contact:${row.accountId}`, row.sealedValue),
  addedAt: row.createdAt,
});
export type OpenContact = ReturnType<typeof openContact>;

/**
 * Teléfonos y emails de la cuenta, descifrados y el más antiguo primero: es el que recibe el código
 * de confirmar. Solo para su dueño o para avisarle.
 */
export async function accountContacts(
  ctx: IdentityContext,
  accountId: string,
): Promise<OpenContact[]> {
  const rows = await ctx.db
    .select()
    .from(contacts)
    .where(eq(contacts.accountId, accountId))
    .orderBy(contacts.createdAt);
  return rows.map((row) => openContact(ctx, row));
}

/** Escribe a la vez a varios contactos. Con que llegue a uno, basta; si no llega a ninguno, falla. */
export async function tellContacts(
  ctx: IdentityContext,
  to: OpenContact[],
  template: string,
  vars: Record<string, string> = {},
  language?: Locale,
): Promise<void> {
  const sent = await Promise.allSettled(
    to.map(({ channel, value }) =>
      ctx.sender.send(
        { channel: channel === 'phone' ? 'sms' : 'email', address: value, language },
        template,
        vars,
      ),
    ),
  );
  const failed = sent.find((result) => result.status === 'rejected');
  if (failed && !sent.some((result) => result.status === 'fulfilled')) throw failed.reason;
}

/** Escribe a la persona por todos sus contactos. */
export async function tellOwner(
  ctx: IdentityContext,
  accountId: string,
  template: string,
  vars: Record<string, string> = {},
  language?: Locale,
): Promise<void> {
  await tellContacts(ctx, await accountContacts(ctx, accountId), template, vars, language);
}

/**
 * Ha cambiado cómo se entra en la cuenta (dos pasos, passkeys). El cambio ya está hecho: que el
 * aviso no salga no lo deshace.
 */
export const tellAccessChanged = (ctx: IdentityContext, accountId: string): Promise<void> =>
  tellOwner(ctx, accountId, 'access_changed').catch(() => {});

import { workDay } from '@lumen/contracts';
import { and, inArray } from 'drizzle-orm';
import type { TrabajoContext } from './context';
import { payable, shiftTotal } from './contract-state';
import { contracts } from './schema';

/** De estas personas, las que tienen cuenta en Banco. Sin Banco no hay cuenta que echar en falta. */
export async function withAccount(ctx: TrabajoContext, accountIds: string[]): Promise<Set<string>> {
  if (!accountIds.length || !ctx.wallet) return new Set(accountIds);
  return ctx.wallet.canReceive([...new Set(accountIds)]);
}

type ContractRow = typeof contracts.$inferSelect;

/** Turnos ya llegados, firmados y sin pagar de unas empresas. */
export async function owedBy(ctx: TrabajoContext, companyIds: string[]): Promise<ContractRow[]> {
  if (!companyIds.length) return [];
  return ctx.db
    .select()
    .from(contracts)
    .where(and(inArray(contracts.companyId, companyIds), payable(workDay(ctx.clock.now()))))
    .orderBy(contracts.startsOn, contracts.id);
}

/**
 * Los que se pueden pagar ya y los que esperan a que la persona abra su cuenta. Estos no impiden que
 * nadie se vaya: la empresa no puede pagarlos aunque quiera.
 */
export async function splitByAccount(ctx: TrabajoContext, owed: ContractRow[]) {
  const reachable = await withAccount(
    ctx,
    owed.map((row) => row.workerId),
  );
  return {
    payable: owed.filter((row) => reachable.has(row.workerId)),
    waiting: owed.filter((row) => !reachable.has(row.workerId)),
  };
}

/**
 * Lo que debe y puede pagar por turnos ya hechos: es lo que una medida no le deja llevarse (BAN-10).
 * Nada, si no lo puede pagar desde aquí: Banco está apagado, o tiene una medida, que le deja gastar en
 * esto lo que tiene pero no meter más, y no le llega para ninguno.
 */
export async function owedCents(
  ctx: TrabajoContext,
  accountId: string,
  companyIds: string[],
): Promise<number> {
  const { payable: owed } = await splitByAccount(ctx, await owedBy(ctx, companyIds));
  if (!owed.length || !ctx.wallet) return 0;
  const totals = owed.map((row) => shiftTotal(row) ?? 0);
  const all = totals.reduce((sum, cents) => sum + cents, 0);
  if (!(await ctx.identity.restrictedAmong([accountId])).size) return all;
  return (await ctx.wallet.balance(accountId)) >= Math.min(...totals) ? all : 0;
}

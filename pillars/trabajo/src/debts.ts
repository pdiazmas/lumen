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

/**
 * Turnos ya llegados, firmados y sin pagar de unas empresas. Los de quien no tiene dónde cobrar no
 * cuentan: la empresa no puede pagarlos, y otra persona no puede impedir que alguien se vaya.
 */
export async function owedBy(ctx: TrabajoContext, companyIds: string[]) {
  if (!companyIds.length) return [];
  const owed = await ctx.db
    .select()
    .from(contracts)
    .where(and(inArray(contracts.companyId, companyIds), payable(workDay(ctx.clock.now()))))
    .orderBy(contracts.startsOn, contracts.id);
  const reachable = await withAccount(
    ctx,
    owed.map((row) => row.workerId),
  );
  return owed.filter((row) => reachable.has(row.workerId));
}

/**
 * Si lo que debe le impide irse. No, si no lo puede pagar desde aquí: Banco está apagado, o tiene una
 * medida, que le deja gastar en esto lo que tiene pero no meter más, y no le llega para ninguno.
 */
export async function mustPayFirst(
  ctx: TrabajoContext,
  accountId: string,
  companyIds: string[],
): Promise<boolean> {
  const owed = await owedBy(ctx, companyIds);
  if (!owed.length || !ctx.wallet) return false;
  if (!(await ctx.identity.restrictedAmong([accountId])).size) return true;
  const cheapest = Math.min(...owed.map((row) => shiftTotal(row) ?? 0));
  return (await ctx.wallet.balance(accountId)) >= cheapest;
}

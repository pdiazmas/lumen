import { workDay } from '@lumen/contracts';
import { and, inArray } from 'drizzle-orm';
import type { TrabajoContext } from './context';
import { payable } from './contract-state';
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
export async function hasUnpaid(ctx: TrabajoContext, companyIds: string[]): Promise<boolean> {
  if (!companyIds.length) return false;
  const owed = await ctx.db
    .selectDistinct({ workerId: contracts.workerId })
    .from(contracts)
    .where(and(inArray(contracts.companyId, companyIds), payable(workDay(ctx.clock.now()))));
  const reachable = await withAccount(
    ctx,
    owed.map((row) => row.workerId),
  );
  return reachable.size > 0;
}

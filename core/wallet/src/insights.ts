import type { MonthSummary, MovementKind, Statement } from '@lumen/contracts';
import { and, asc, eq, gte, lt, or, sql } from 'drizzle-orm';
import type { AccountService } from './accounts';
import type { WalletContext } from './context';
import type { AccountRow } from './ledger';
import type { MovementService } from './movements';
import { budgets, entries, transfers } from './schema';

/** Tope de movimientos de un extracto. */
const STATEMENT_MAX = 500;

/** Primer instante de un mes `AAAA-MM` y del siguiente, en UTC. */
function monthRange(month: string): { from: Date; to: Date } {
  const [year, index] = month.split('-').map(Number) as [number, number];
  return { from: new Date(Date.UTC(year, index - 1, 1)), to: new Date(Date.UTC(year, index, 1)) };
}

/** Resumen mensual, presupuesto y extracto (BAN-20, BAN-35). Todo sale del libro; nada se guarda aparte. */
export class InsightService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly movements: MovementService,
  ) {}

  /** Los asientos del mes en los que participa la cuenta, del más antiguo al más reciente. */
  private monthRows(account: AccountRow, month: string) {
    const { from, to } = monthRange(month);
    return this.ctx.db
      .select()
      .from(transfers)
      .where(
        and(
          or(eq(transfers.debitAccountId, account.id), eq(transfers.creditAccountId, account.id)),
          gte(transfers.createdAt, from),
          lt(transfers.createdAt, to),
        ),
      )
      .orderBy(asc(transfers.id))
      .limit(STATEMENT_MAX);
  }

  async budget(ownerId: string): Promise<number | null> {
    const [row] = await this.ctx.db.select().from(budgets).where(eq(budgets.ownerId, ownerId));
    return row?.limitCents ?? null;
  }

  /** Pone, cambia o quita (`null`) el presupuesto mensual de gasto. */
  async setBudget(ownerId: string, limitCents: number | null): Promise<void> {
    await this.accounts.require(ownerId);
    if (limitCents === null) {
      await this.ctx.db.delete(budgets).where(eq(budgets.ownerId, ownerId));
      return;
    }
    await this.ctx.db
      .insert(budgets)
      .values({ ownerId, limitCents })
      .onConflictDoUpdate({ target: budgets.ownerId, set: { limitCents } });
  }

  /** Lo gastado y lo recibido en el mes. Apartar dinero en una hucha propia no cuenta. */
  async summary(ownerId: string, month: string): Promise<MonthSummary> {
    const account = await this.accounts.require(ownerId);
    const rows = (await this.monthRows(account, month)).filter((row) => row.kind !== 'hucha');
    const spent = new Map<MovementKind, number>();
    let receivedCents = 0;
    for (const row of rows) {
      if (row.creditAccountId === account.id) receivedCents += row.amountCents;
      else spent.set(row.kind, (spent.get(row.kind) ?? 0) + row.amountCents);
    }
    const byKind = [...spent].map(([kind, cents]) => ({ kind, cents }));
    return {
      month,
      spentCents: byKind.reduce((sum, item) => sum + item.cents, 0),
      receivedCents,
      byKind: byKind.sort((a, b) => b.cents - a.cents),
      budgetCents: await this.budget(ownerId),
    };
  }

  /** Extracto del mes: saldo al empezar, movimientos y saldo al acabar. */
  async statement(ownerId: string, month: string): Promise<Statement> {
    const account = await this.accounts.require(ownerId);
    const { from, to } = monthRange(month);
    const before = async (date: Date) => {
      const [row] = await this.ctx.db
        .select({ total: sql<string>`coalesce(sum(${entries.amountCents}), 0)` })
        .from(entries)
        .where(and(eq(entries.accountId, account.id), lt(entries.createdAt, date)));
      return Number(row?.total ?? 0);
    };
    const [rows, openingCents, closingCents] = await Promise.all([
      this.monthRows(account, month),
      before(from),
      before(to),
    ]);
    return {
      month,
      iban: account.iban!,
      openingCents,
      closingCents,
      movements: await this.movements.hydrate(account, rows),
    };
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(budgets).where(eq(budgets.ownerId, ownerId));
  }
}

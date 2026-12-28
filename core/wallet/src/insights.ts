import {
  BUDGET_WARNING_RATIO,
  type MonthSummary,
  type MovementKind,
  type Statement,
} from '@lumen/contracts';
import { and, asc, eq, gte, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AccountService } from './accounts';
import { idFrom, monthOf, monthRange } from './calendar';
import type { WalletContext } from './context';
import type { AccountRow } from './ledger';
import type { MovementService } from './movements';
import { budgets, entries, transfers } from './schema';

const refunded = alias(transfers, 'refunded');

/** Resumen mensual, presupuesto y extracto (BAN-20, BAN-35). Todo sale del libro; nada se guarda aparte. */
export class InsightService {
  constructor(
    private readonly ctx: WalletContext,
    private readonly accounts: AccountService,
    private readonly movements: MovementService,
  ) {}

  /** Los asientos de un mes en los que participa la cuenta. */
  private inMonth(account: AccountRow, month: string) {
    const { from, to } = monthRange(month);
    return and(
      or(eq(transfers.debitAccountId, account.id), eq(transfers.creditAccountId, account.id)),
      gte(transfers.id, idFrom(from)),
      lt(transfers.id, idFrom(to)),
    );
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

  /**
   * Lo gastado y lo recibido en el mes. Apartar dinero en una hucha propia no cuenta, y una
   * devolución resta del gasto de su tipo: no es un ingreso, salvo lo que pase de lo gastado.
   */
  async summary(ownerId: string, month: string): Promise<MonthSummary> {
    const account = await this.accounts.require(ownerId);
    const kind = sql<MovementKind>`coalesce(${refunded.kind}, ${transfers.kind})`;
    const incoming = sql<boolean>`${transfers.creditAccountId} = ${account.id}`;
    const rows = await this.ctx.db
      .select({
        kind,
        incoming,
        refund: sql<boolean>`${refunded.id} is not null`,
        cents: sql<string>`sum(${transfers.amountCents})`,
      })
      .from(transfers)
      .leftJoin(refunded, eq(refunded.id, transfers.refundOf))
      .where(and(this.inMonth(account, month), ne(transfers.kind, 'hucha')))
      .groupBy(sql`1, 2, 3`);
    const net = new Map<MovementKind, number>();
    let receivedCents = 0;
    for (const row of rows) {
      const cents = Number(row.cents);
      if (row.incoming && !row.refund) receivedCents += cents;
      else net.set(row.kind, (net.get(row.kind) ?? 0) + (row.incoming ? -cents : cents));
    }
    const byKind: MonthSummary['byKind'] = [];
    for (const [spentOn, cents] of net) {
      if (cents > 0) byKind.push({ kind: spentOn, cents });
      else receivedCents -= cents;
    }
    return {
      month,
      spentCents: byKind.reduce((sum, item) => sum + item.cents, 0),
      receivedCents,
      byKind: byKind.sort((a, b) => b.cents - a.cents),
      budgetCents: await this.budget(ownerId),
    };
  }

  /**
   * El aviso del presupuesto que toca ahora, el de acercarse o el de llegar al tope, con el momento
   * en que se cruzó. Si una devolución deja el gasto por debajo, vuelve al anterior o a ninguno. El
   * gasto se cuenta como en el resumen: una devolución solo resta del gasto de su tipo.
   */
  async budgetAlert(ownerId: string): Promise<{ month: string; percent: number; at: Date } | null> {
    const limitCents = await this.budget(ownerId);
    if (limitCents === null) return null;
    const account = await this.accounts.require(ownerId);
    const month = monthOf(this.ctx.clock.now());
    const rows = await this.ctx.db
      .select({
        kind: sql<MovementKind>`coalesce(${refunded.kind}, ${transfers.kind})`,
        cents: sql<number>`case when ${transfers.debitAccountId} = ${account.id} then ${transfers.amountCents} else -${transfers.amountCents} end`,
        at: transfers.createdAt,
      })
      .from(transfers)
      .leftJoin(refunded, eq(refunded.id, transfers.refundOf))
      .where(
        and(
          this.inMonth(account, month),
          ne(transfers.kind, 'hucha'),
          or(eq(transfers.debitAccountId, account.id), isNotNull(transfers.refundOf)),
        ),
      )
      .orderBy(asc(transfers.id));
    const net = new Map<MovementKind, number>();
    const spent = () => [...net.values()].reduce((sum, cents) => sum + Math.max(0, cents), 0);
    const levels = [
      { percent: 100, fromCents: limitCents, at: null as Date | null },
      { percent: 80, fromCents: limitCents * BUDGET_WARNING_RATIO, at: null as Date | null },
    ];
    for (const { kind, cents, at } of rows) {
      net.set(kind, (net.get(kind) ?? 0) + cents);
      // Si una devolución deja el gasto por debajo, volver a pasarlo es un aviso nuevo.
      for (const level of levels) level.at = spent() >= level.fromCents ? (level.at ?? at) : null;
    }
    const current = levels.find((level) => level.at);
    return current?.at ? { month, percent: current.percent, at: current.at } : null;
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
      this.ctx.db
        .select()
        .from(transfers)
        .where(this.inMonth(account, month))
        .orderBy(asc(transfers.id)),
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

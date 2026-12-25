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
   * El último aviso del presupuesto que se ha cruzado este mes, con el momento en que se cruzó: el
   * de acercarse o el de llegar al tope. Si una devolución lo ha dejado por debajo, no hay aviso.
   */
  async budgetAlert(ownerId: string): Promise<{ month: string; percent: number; at: Date } | null> {
    const limitCents = await this.budget(ownerId);
    if (limitCents === null) return null;
    const account = await this.accounts.require(ownerId);
    const month = monthOf(this.ctx.clock.now());
    if ((await this.summary(ownerId, month)).spentCents < limitCents * BUDGET_WARNING_RATIO) {
      return null;
    }
    const rows = await this.ctx.db
      .select({
        cents: transfers.amountCents,
        outgoing: sql<boolean>`${transfers.debitAccountId} = ${account.id}`,
        at: transfers.createdAt,
      })
      .from(transfers)
      .where(
        and(
          this.inMonth(account, month),
          ne(transfers.kind, 'hucha'),
          or(eq(transfers.debitAccountId, account.id), isNotNull(transfers.refundOf)),
        ),
      )
      .orderBy(asc(transfers.id));
    let spent = 0;
    let alert: { month: string; percent: number; at: Date } | null = null;
    for (const { cents, outgoing, at } of rows) {
      spent += outgoing ? cents : -cents;
      const percent =
        spent >= limitCents ? 100 : spent >= limitCents * BUDGET_WARNING_RATIO ? 80 : 0;
      if (percent > (alert?.percent ?? 0)) alert = { month, percent, at };
    }
    return alert;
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

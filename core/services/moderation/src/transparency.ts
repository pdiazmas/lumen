import type { TransparencyReport } from '@lumen/contracts';
import { aliasedTable, and, count, eq, gte, lt, notExists, sql } from 'drizzle-orm';
import type { ModerationContext } from './context';
import { appeals, cases, decisions } from './schema';

const tally = <K extends string>(rows: { key: K; n: number }[]) =>
  Object.fromEntries(rows.map((r) => [r.key, r.n])) as Record<K, number>;

/** Cifras del informe de transparencia de un periodo (DSA art. 15 y 24). Sin datos personales. */
export class TransparencyService {
  constructor(private readonly ctx: ModerationContext) {}

  async report(from: Date, to: Date): Promise<TransparencyReport> {
    const { db } = this.ctx;
    const opened = and(gte(cases.openedAt, from), lt(cases.openedAt, to));
    // Deshacer una medida por una reclamación ya sale en las reclamaciones: no es otra decisión.
    const claimed = aliasedTable(decisions, 'claimed');
    const undoing = db
      .select({ id: appeals.id })
      .from(appeals)
      .innerJoin(claimed, eq(claimed.id, appeals.decisionId))
      .where(
        and(
          eq(claimed.caseId, decisions.caseId),
          eq(appeals.status, 'revocada'),
          eq(appeals.resolvedAt, decisions.decidedAt),
        ),
      );
    const decided = and(
      gte(decisions.decidedAt, from),
      lt(decisions.decidedAt, to),
      notExists(undoing),
    );
    const byReason = await db
      .select({ key: cases.reason, n: count() })
      .from(cases)
      .where(opened)
      .groupBy(cases.reason);
    const byDetection = await db
      .select({ key: cases.detection, n: count() })
      .from(cases)
      .where(opened)
      .groupBy(cases.detection);
    const byAction = await db
      .select({ key: decisions.action, n: count() })
      .from(decisions)
      .where(decided)
      .groupBy(decisions.action);
    const byGround = await db
      .select({ key: decisions.ground, n: count() })
      .from(decisions)
      .where(decided)
      .groupBy(decisions.ground);
    const appealRows = await db
      .select({ key: appeals.status, n: count() })
      .from(appeals)
      .where(and(gte(appeals.createdAt, from), lt(appeals.createdAt, to)))
      .groupBy(appeals.status);
    const [median] = await db
      .select({
        hours: sql<
          number | null
        >`percentile_cont(0.5) within group (order by extract(epoch from ${decisions.decidedAt} - ${cases.openedAt}) / 3600)`,
      })
      .from(decisions)
      .innerJoin(cases, sql`${cases.id} = ${decisions.caseId}`)
      .where(decided);
    const hours = median?.hours;
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      casesByReason: tally(byReason),
      casesByDetection: tally(byDetection),
      decisionsByAction: tally(byAction),
      decisionsByGround: tally(byGround),
      medianHoursToDecision: hours === null || hours === undefined ? null : Number(hours),
      appeals: tally(appealRows),
    };
  }
}

import {
  APPEAL_WINDOW_DAYS,
  type CenterSource,
  type MyDecision,
  type MyModeration,
  type MyReport,
  type Notice,
} from '@lumen/contracts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { toDecision } from './cases';
import type { ModerationContext } from './context';
import { appeals, cases, decisions, reports } from './schema';

type CaseRow = typeof cases.$inferSelect;

/** Lo que ve cada persona: sus denuncias y las decisiones sobre lo suyo (m-trv-mis-denuncias). */
export class MineService {
  constructor(private readonly ctx: ModerationContext) {}

  async get(accountId: string): Promise<MyModeration> {
    const reported = await this.ctx.db
      .select({ report: reports, case: cases })
      .from(reports)
      .innerJoin(cases, eq(cases.id, reports.caseId))
      .where(eq(reports.reporterId, accountId))
      .orderBy(desc(reports.createdAt))
      .limit(50);
    const affected = await this.ctx.db
      .select()
      .from(cases)
      .innerJoin(decisions, eq(decisions.caseId, cases.id))
      .where(eq(cases.accountId, accountId))
      .orderBy(desc(decisions.decidedAt))
      .limit(50);
    const affectedCases = [...new Map(affected.map((r) => [r.cases.id, r.cases])).values()];
    const outcome = await this.outcomes(
      [...reported.map((r) => r.case), ...affectedCases],
      accountId,
    );
    const myReports: MyReport[] = reported.map(({ report, case: row }) => ({
      ...outcome(row),
      reason: report.reason,
      reportedAt: report.createdAt.toISOString(),
    }));
    const myDecisions: MyDecision[] = affectedCases.map(outcome);
    return { reports: myReports, decisions: myDecisions };
  }

  /**
   * Avisa en el centro de cada decisión sobre lo que denunció y de cada medida sobre lo suyo,
   * mientras se puede reclamar.
   */
  center(): CenterSource {
    return {
      topic: 'seguridad',
      notices: async ({ accountId }) => {
        const { reports: mine, decisions: onMe } = await this.get(accountId);
        const since = new Date(
          this.ctx.clock.now().getTime() - APPEAL_WINDOW_DAYS * 86_400_000,
        ).toISOString();
        const toNotices =
          (kind: 'seguridad.decision' | 'seguridad.measure') =>
          ({ caseId, decision }: MyDecision): Notice[] =>
            decision && decision.decidedAt > since
              ? [
                  {
                    id: `${kind}:${caseId}:${decision.decidedAt}`,
                    topic: 'seguridad',
                    kind,
                    actors: [],
                    others: 0,
                    ref: caseId,
                    detail: decision.action,
                    at: decision.decidedAt,
                  },
                ]
              : [];
        return [
          ...mine.flatMap(toNotices('seguridad.decision')),
          ...onMe.flatMap((mine) =>
            toNotices(
              mine.decision?.action === 'sin-infraccion'
                ? 'seguridad.decision'
                : 'seguridad.measure',
            )(mine),
          ),
        ];
      },
    };
  }

  /** Última decisión de cada caso y si esta persona la reclamó. */
  private async outcomes(rows: CaseRow[], accountId: string) {
    const ids = [...new Set(rows.map((r) => r.id))];
    const history =
      ids.length === 0
        ? []
        : await this.ctx.db
            .select()
            .from(decisions)
            .where(inArray(decisions.caseId, ids))
            .orderBy(decisions.decidedAt);
    const latest = new Map(history.map((d) => [d.caseId, d]));
    const decisionIds = history.map((d) => d.id);
    const claimed =
      decisionIds.length === 0
        ? []
        : await this.ctx.db
            .select({ decisionId: appeals.decisionId, status: appeals.status })
            .from(appeals)
            .where(and(inArray(appeals.decisionId, decisionIds), eq(appeals.accountId, accountId)));
    const appealOf = new Map(claimed.map((a) => [a.decisionId, a.status]));
    const caseAppeal = new Map(history.map((d) => [d.caseId, appealOf.get(d.id)]));
    return (row: CaseRow): MyDecision => {
      const decision = latest.get(row.id);
      return {
        caseId: row.id,
        origin: row.origin,
        target: row.target,
        reason: row.reason,
        decision: decision ? toDecision(decision) : null,
        appeal: caseAppeal.get(row.id) ?? null,
      };
    };
  }
}

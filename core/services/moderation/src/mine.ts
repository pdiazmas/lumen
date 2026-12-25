import {
  APPEAL_WINDOW_DAYS,
  type CenterSource,
  type MyDecision,
  type MyModeration,
  type MyReport,
  type Notice,
} from '@lumen/contracts';
import { and, desc, eq, gt, inArray, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { toDecision } from './cases';
import type { ModerationContext } from './context';
import { appeals, cases, decisions, reports } from './schema';

type CaseRow = typeof cases.$inferSelect;

/**
 * A quien denunció se le cuenta el resultado, no los motivos, que pueden llevar datos de la persona
 * afectada. Si el caso ha vuelto a la cola, está otra vez en revisión.
 */
const forReporter = (row: CaseRow, outcome: MyDecision): MyDecision => ({
  ...outcome,
  decision:
    row.status === 'abierto' || !outcome.decision ? null : { ...outcome.decision, statement: '' },
});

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
      ...forReporter(row, outcome(row)),
      reason: report.reason,
      reportedAt: report.createdAt.toISOString(),
      closed: row.status === 'resuelto',
    }));
    // Una denuncia archivada sin que hubiera medida no se le cuenta: solo sabría que la denunciaron.
    const measured = new Set(
      affected.filter((r) => r.decisions.action !== 'sin-infraccion').map((r) => r.cases.id),
    );
    const myDecisions: MyDecision[] = affectedCases.filter((c) => measured.has(c.id)).map(outcome);
    return { reports: myReports, decisions: myDecisions };
  }

  /**
   * Avisa en el centro de cada decisión sobre lo que denunció, de cada medida sobre lo suyo y de
   * la respuesta a sus reclamaciones, mientras se puede reclamar.
   */
  center(): CenterSource {
    return {
      topic: 'seguridad',
      notices: async ({ accountId }) => {
        const { reports: mine, decisions: onMe } = await this.get(accountId);
        const start = new Date(this.ctx.clock.now().getTime() - APPEAL_WINDOW_DAYS * 86_400_000);
        const since = start.toISOString();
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
          ...(await this.answered(accountId, start)),
        ];
      },
    };
  }

  /**
   * Reclamaciones contestadas. Si al darle la razón se deshizo la medida, ya se entera por esa
   * decisión nueva, que lleva la misma fecha.
   */
  private async answered(accountId: string, since: Date): Promise<Notice[]> {
    const undone = alias(decisions, 'undone');
    const rows = await this.ctx.db
      .select({ appeal: appeals, caseId: decisions.caseId })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(
        and(
          eq(appeals.accountId, accountId),
          gt(appeals.resolvedAt, since),
          notExists(
            this.ctx.db
              .select()
              .from(undone)
              .where(
                and(eq(undone.caseId, decisions.caseId), eq(undone.decidedAt, appeals.resolvedAt)),
              ),
          ),
        ),
      );
    return rows.map(({ appeal, caseId }) => ({
      id: `seguridad.appeal:${appeal.id}`,
      topic: 'seguridad',
      kind: 'seguridad.appeal',
      actors: [],
      others: 0,
      ref: caseId,
      detail: appeal.status,
      at: appeal.resolvedAt!.toISOString(),
    }));
  }

  /**
   * Última decisión de cada caso y si esta persona la reclamó. Con el caso otra vez en la cola,
   * cuenta su última reclamación aunque fuera de una decisión anterior.
   */
  private async outcomes(rows: CaseRow[], accountId: string) {
    const ids = [...new Set(rows.map((r) => r.id))];
    const history =
      ids.length === 0
        ? []
        : await this.ctx.db
            .select()
            .from(decisions)
            .where(inArray(decisions.caseId, ids))
            .orderBy(decisions.decidedAt, decisions.id);
    const latest = new Map(history.map((d) => [d.caseId, d]));
    const decisionIds = history.map((d) => d.id);
    const claimed =
      decisionIds.length === 0
        ? []
        : await this.ctx.db
            .select({
              decisionId: appeals.decisionId,
              status: appeals.status,
              resolution: appeals.resolution,
            })
            .from(appeals)
            .where(and(inArray(appeals.decisionId, decisionIds), eq(appeals.accountId, accountId)));
    const appealOf = new Map(claimed.map((a) => [a.decisionId, a]));
    const lastAppeal = new Map(
      history.flatMap((d) => (appealOf.has(d.id) ? [[d.caseId, appealOf.get(d.id)!]] : [])),
    );
    return (row: CaseRow): MyDecision => {
      const decision = latest.get(row.id);
      const appeal =
        row.status === 'abierto' ? lastAppeal.get(row.id) : decision && appealOf.get(decision.id);
      return {
        caseId: row.id,
        origin: row.origin,
        target: row.target,
        reason: row.reason,
        decision: decision ? toDecision(decision) : null,
        appeal: appeal?.status ?? null,
        appealResolution: appeal?.resolution ?? null,
      };
    };
  }
}

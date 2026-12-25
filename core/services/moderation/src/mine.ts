import {
  APPEAL_WINDOW_DAYS,
  type CenterSource,
  type MyDecision,
  type MyModeration,
  type MyReport,
  type Notice,
} from '@lumen/contracts';
import { and, desc, eq, gt, inArray, ne } from 'drizzle-orm';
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

  /** Para la copia de datos (NUC-17): todas las denuncias, y lo que escribió al reclamar. */
  async export(accountId: string) {
    const written = await this.ctx.db
      .select({
        text: appeals.text,
        status: appeals.status,
        resolution: appeals.resolution,
        createdAt: appeals.createdAt,
      })
      .from(appeals)
      .where(eq(appeals.accountId, accountId));
    return { ...(await this.get(accountId, null)), appeals: written };
  }

  async get(accountId: string, limit: number | null = 50): Promise<MyModeration> {
    const mine = this.ctx.db
      .select({ report: reports, case: cases })
      .from(reports)
      .innerJoin(cases, eq(cases.id, reports.caseId))
      .where(eq(reports.reporterId, accountId))
      .orderBy(desc(reports.createdAt))
      .$dynamic();
    const reported = await (limit ? mine.limit(limit) : mine);
    // Solo medidas, y todas: una denuncia archivada no se le cuenta, porque solo sabría que la
    // denunciaron, y muchas no pueden tapar la medida que sí tiene (RIN-01).
    const affected = await this.ctx.db
      .select()
      .from(cases)
      .innerJoin(decisions, eq(decisions.caseId, cases.id))
      .where(and(eq(cases.accountId, accountId), ne(decisions.action, 'sin-infraccion')))
      .orderBy(desc(decisions.decidedAt));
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
    return { reports: myReports, decisions: affectedCases.map(outcome) };
  }

  /**
   * Avisa en el centro de cada decisión sobre lo que denunció, de cada medida sobre lo suyo y de
   * la respuesta a sus reclamaciones, mientras se puede reclamar.
   */
  center(): CenterSource {
    return {
      topic: 'seguridad',
      notices: async ({ accountId }) => {
        const start = new Date(this.ctx.clock.now().getTime() - APPEAL_WINDOW_DAYS * 86_400_000);
        const [{ reports: mine, decisions: onMe }, answers] = await Promise.all([
          this.get(accountId),
          this.answered(accountId, start),
        ]);
        // Si se le dio la razón, de la decisión nueva ya se entera por la respuesta (JOR-02).
        const told = new Set(answers.map(({ ref, at }) => `${ref} ${at}`));
        const news = onMe.filter((d) => !told.has(`${d.caseId} ${d.decision?.decidedAt}`));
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
          ...news.flatMap((mine) =>
            toNotices(
              mine.decision?.action === 'sin-infraccion'
                ? 'seguridad.decision'
                : 'seguridad.measure',
            )(mine),
          ),
          ...answers,
        ];
      },
    };
  }

  /** Reclamaciones contestadas. */
  private async answered(accountId: string, since: Date): Promise<Notice[]> {
    const rows = await this.ctx.db
      .select({ appeal: appeals, caseId: decisions.caseId })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(and(eq(appeals.accountId, accountId), gt(appeals.resolvedAt, since)));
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
   * Última decisión de cada caso y si esta persona la reclamó. Con el caso otra vez en la cola, o si
   * la decisión es la respuesta a su reclamación, cuenta la última aunque fuera de una anterior.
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
              resolvedAt: appeals.resolvedAt,
            })
            .from(appeals)
            .where(and(inArray(appeals.decisionId, decisionIds), eq(appeals.accountId, accountId)));
    const appealOf = new Map(claimed.map((a) => [a.decisionId, a]));
    const lastAppeal = new Map(
      history.flatMap((d) => (appealOf.has(d.id) ? [[d.caseId, appealOf.get(d.id)!]] : [])),
    );
    return (row: CaseRow): MyDecision => {
      const decision = latest.get(row.id);
      const last = lastAppeal.get(row.id);
      const answers = last?.resolvedAt?.getTime() === decision?.decidedAt.getTime();
      const appeal =
        row.status === 'abierto' || answers ? last : decision && appealOf.get(decision.id);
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

import type {
  CaseDetail,
  CaseEvidence,
  Decision,
  ModerationCase,
  ModerationQueue,
  StaffAppeal,
} from '@lumen/contracts';
import { APPEAL_WINDOW_DAYS, LumenError } from '@lumen/contracts';
import { and, asc, count, desc, eq, inArray, isNotNull, min } from 'drizzle-orm';
import type { ModerationContext } from './context';
import { appeals, cases, decisions, notices, reports } from './schema';

type CaseRow = typeof cases.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;

const DAY_MS = 86_400_000;
/** Orden de la cola: lo que afecta a menores antes que nada y luego lo urgente. */
export const PRIORITY = { normal: 0, urgent: 1, minor: 2 } as const;
/** Lo más que devuelve de una vez la cola; el total va aparte. */
const QUEUE_PAGE = 100;

export const caseRef = (seq: number) => `M-${seq}`;

/** El caso abierto sobre un contenido, si lo hay: solo puede haber uno a la vez. */
export const openCaseOf = (t: Pick<CaseRow, 'origin' | 'target' | 'targetId'>) =>
  and(
    eq(cases.origin, t.origin),
    eq(cases.target, t.target),
    eq(cases.targetId, t.targetId),
    eq(cases.status, 'abierto'),
  );

export function toDecision(row: DecisionRow): Decision {
  return {
    action: row.action,
    ground: row.ground,
    statement: row.statement,
    automatedDetection: row.automatedDetection,
    decidedAt: row.decidedAt.toISOString(),
    appealUntil: new Date(row.decidedAt.getTime() + APPEAL_WINDOW_DAYS * DAY_MS).toISOString(),
  };
}

const EMPTY_EVIDENCE: CaseEvidence = { text: null, mediaIds: [], messages: [], told: [] };

/** Cola de moderación y ficha de cada caso para el personal (TRV-22). */
export class CaseService {
  constructor(private readonly ctx: ModerationContext) {}

  async find(caseId: string): Promise<CaseRow> {
    const [row] = await this.ctx.db.select().from(cases).where(eq(cases.id, caseId));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Caso para comprobar el acceso, sin leer las pruebas. */
  async summary(caseId: string): Promise<ModerationCase> {
    const [summary] = await this.withCounts([await this.find(caseId)]);
    return summary!;
  }

  /** Casos abiertos, urgentes primero y luego por antigüedad (d-adm-moderacion). */
  async queue(origin?: ModerationCase['origin']): Promise<ModerationQueue> {
    const where = and(eq(cases.status, 'abierto'), origin ? eq(cases.origin, origin) : undefined);
    const total = await this.ctx.db.$count(cases, where);
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(where)
      .orderBy(desc(cases.priority), asc(cases.openedAt))
      .limit(QUEUE_PAGE);
    return { cases: await this.withCounts(rows), total };
  }

  /** Casos sobre una cuenta, el más reciente primero, con sus decisiones (ficha del panel). */
  async byAccount(accountId: string) {
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(eq(cases.accountId, accountId))
      .orderBy(desc(cases.openedAt))
      .limit(100);
    const summaries = await this.withCounts(rows);
    const history =
      rows.length === 0
        ? []
        : await this.ctx.db
            .select()
            .from(decisions)
            .where(
              inArray(
                decisions.caseId,
                rows.map((r) => r.id),
              ),
            )
            .orderBy(desc(decisions.decidedAt));
    return { cases: summaries, decisions: history };
  }

  /** Números de los casos abiertos sobre una cuenta: justifican un acceso temporal (SEC-21). */
  async openRefs(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ seq: cases.seq })
      .from(cases)
      .where(and(eq(cases.accountId, accountId), eq(cases.status, 'abierto')));
    return rows.map((r) => caseRef(r.seq));
  }

  /** Denuncias recibidas por cada cuenta (d-adm-usuarios). */
  async reportCounts(accountIds: string[]): Promise<Map<string, number>> {
    if (accountIds.length === 0) return new Map();
    const rows = await this.ctx.db
      .select({ accountId: cases.accountId, n: count() })
      .from(reports)
      .innerJoin(cases, eq(cases.id, reports.caseId))
      .where(inArray(cases.accountId, accountIds))
      .groupBy(cases.accountId);
    return new Map(rows.map((r) => [r.accountId!, r.n]));
  }

  /** Lo que espera a una persona del equipo: casos abiertos y reclamaciones sin resolver. */
  async stats(): Promise<{ pending: number; oldest: Date | null }> {
    const [open] = await this.ctx.db
      .select({ n: count(), oldest: min(cases.openedAt) })
      .from(cases)
      .where(eq(cases.status, 'abierto'));
    const [claimed] = await this.ctx.db
      .select({ n: count(), oldest: min(appeals.createdAt) })
      .from(appeals)
      .where(eq(appeals.status, 'abierta'));
    const waiting = [open?.oldest, claimed?.oldest].filter((date) => !!date);
    return {
      pending: (open?.n ?? 0) + (claimed?.n ?? 0),
      oldest: waiting.sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
    };
  }

  async detail(caseId: string): Promise<CaseDetail> {
    const row = await this.find(caseId);
    const [[summary], evidence, received, history] = await Promise.all([
      this.withCounts([row]),
      this.evidence(row),
      this.ctx.db
        .select({ url: notices.url, explanation: notices.explanation })
        .from(notices)
        .where(eq(notices.caseId, caseId))
        .orderBy(asc(notices.createdAt)),
      this.decisions(caseId),
    ]);
    return {
      case: summary!,
      evidence,
      notices: received,
      decisions: history.map((d) => ({ ...toDecision(d), id: d.id, staffId: d.staffId })),
      appeals: await this.appeals(row, history),
    };
  }

  /** Lo denunciado, con los mensajes o fotos concretos que señaló quien denunció. */
  private async evidence(row: CaseRow) {
    const enforcer = this.ctx.enforcers[row.origin];
    if (!enforcer || row.target === 'enlace') return EMPTY_EVIDENCE;
    const sources = await this.ctx.db
      .select({ id: reports.sourceId })
      .from(reports)
      .where(and(eq(reports.caseId, row.id), isNotNull(reports.sourceId)));
    return enforcer.evidence(
      row.target,
      row.targetId,
      sources.map((s) => s.id!),
    );
  }

  decisions(caseId: string): Promise<DecisionRow[]> {
    return this.ctx.db
      .select()
      .from(decisions)
      .where(eq(decisions.caseId, caseId))
      .orderBy(asc(decisions.decidedAt));
  }

  private async appeals(row: CaseRow, history: DecisionRow[]): Promise<StaffAppeal[]> {
    if (history.length === 0) return [];
    const list = await this.ctx.db
      .select()
      .from(appeals)
      .where(
        inArray(
          appeals.decisionId,
          history.map((d) => d.id),
        ),
      )
      .orderBy(asc(appeals.createdAt));
    return list.map((a) => ({
      id: a.id,
      caseId: row.id,
      by: a.accountId === row.accountId ? 'afectada' : 'denunciante',
      text: a.text,
      status: a.status,
      resolution: a.resolution,
      createdAt: a.createdAt.toISOString(),
    }));
  }

  async withCounts(rows: CaseRow[]): Promise<ModerationCase[]> {
    if (rows.length === 0) return [];
    const counts = await this.ctx.db
      .select({ caseId: reports.caseId, n: count() })
      .from(reports)
      .where(
        inArray(
          reports.caseId,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(reports.caseId);
    const byCase = new Map(counts.map((c) => [c.caseId, c.n]));
    return rows.map((r) => ({
      id: r.id,
      ref: caseRef(r.seq),
      origin: r.origin,
      target: r.target,
      reason: r.reason,
      detection: r.detection,
      urgent: r.priority > 0,
      status: r.status,
      reports: byCase.get(r.id) ?? 0,
      accountId: r.accountId,
      openedAt: r.openedAt.toISOString(),
    }));
  }
}

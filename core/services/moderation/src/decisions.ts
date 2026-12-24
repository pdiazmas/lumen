import {
  APPEAL_WINDOW_DAYS,
  LumenError,
  type AppealRequest,
  type AppealResolution,
  type DecisionAction,
  type DecisionRequest,
  type ModerationTarget,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq } from 'drizzle-orm';
import { CaseService, openCaseOf } from './cases';
import type { ModerationContext } from './context';
import { appeals, cases, decisions, reports } from './schema';

const REMOVABLE: readonly ModerationTarget[] = [
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'producto',
];
const ON_ACCOUNT: readonly DecisionAction[] = ['restringir', 'cerrar'];
const DAY_MS = 86_400_000;

type CaseRow = typeof cases.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;

/**
 * Decisiones del personal con su motivación (DSA art. 17) y reclamaciones internas (art. 20).
 * Siempre decide una persona; la reclamación la resuelve otra distinta de la que decidió.
 */
export class DecisionService {
  constructor(
    private readonly ctx: ModerationContext,
    private readonly cases: CaseService,
  ) {}

  async decide(caseId: string, staffId: string, request: DecisionRequest): Promise<void> {
    const row = await this.cases.find(caseId);
    if (row.status !== 'abierto') throw new LumenError('CONFLICT');
    await this.enforce(row, request.action);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(decisions).values({
        id: uuidv7(),
        caseId,
        ...request,
        automatedDetection: row.detection === 'automatica',
        staffId,
        decidedAt: now,
      });
      await tx.update(cases).set({ status: 'resuelto', closedAt: now }).where(eq(cases.id, caseId));
    });
  }

  /** Reclama la persona afectada o quien denunció, una vez por decisión y dentro de plazo. */
  async appeal(accountId: string, caseId: string, { text }: AppealRequest): Promise<string> {
    const row = await this.cases.find(caseId);
    const decision = (await this.cases.decisions(caseId)).at(-1);
    if (!decision || !(await this.involved(row, accountId))) throw new LumenError('NOT_FOUND');
    const deadline = decision.decidedAt.getTime() + APPEAL_WINDOW_DAYS * DAY_MS;
    if (this.ctx.clock.now().getTime() > deadline) throw new LumenError('CONFLICT');
    const id = uuidv7();
    const inserted = await this.ctx.db
      .insert(appeals)
      .values({ id, decisionId: decision.id, accountId, text, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing()
      .returning({ id: appeals.id });
    if (inserted.length === 0) throw new LumenError('CONFLICT');
    return id;
  }

  /** Reclamaciones abiertas, la más antigua primero. */
  async openAppeals() {
    return this.ctx.db
      .select({ appealId: appeals.id, caseId: decisions.caseId, createdAt: appeals.createdAt })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(eq(appeals.status, 'abierta'))
      .orderBy(appeals.createdAt);
  }

  async resolveAppeal(appealId: string, staffId: string, resolution: AppealResolution) {
    const [found] = await this.ctx.db
      .select({ appeal: appeals, decision: decisions })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(eq(appeals.id, appealId));
    if (!found) throw new LumenError('NOT_FOUND');
    const { appeal, decision } = found;
    if (appeal.status !== 'abierta') throw new LumenError('CONFLICT');
    if (decision.staffId === staffId) throw new LumenError('FORBIDDEN');
    const row = await this.cases.find(decision.caseId);
    const now = this.ctx.clock.now();
    if (resolution.outcome === 'revocada') {
      if (appeal.accountId === row.accountId)
        await this.revert(row, decision, staffId, resolution.resolution);
      else await this.reopen(row);
    }
    await this.ctx.db
      .update(appeals)
      .set({
        status: resolution.outcome,
        resolution: resolution.resolution,
        resolvedBy: staffId,
        resolvedAt: now,
      })
      .where(eq(appeals.id, appealId));
  }

  private async enforce(row: CaseRow, action: DecisionAction) {
    if (action === 'retirar') {
      const enforcer = this.ctx.enforcers[row.origin];
      if (!REMOVABLE.includes(row.target) || !enforcer?.remove)
        throw new LumenError('VALIDATION_FAILED');
      await enforcer.remove(row.target, row.targetId);
    }
    if (ON_ACCOUNT.includes(action)) {
      if (!row.accountId) throw new LumenError('VALIDATION_FAILED');
      if (action === 'restringir') await this.ctx.accounts.restrict(row.accountId);
      else await this.ctx.accounts.close(row.accountId);
    }
  }

  /** La reclamación de la persona afectada prospera: se deshace la medida y se anota. */
  private async revert(row: CaseRow, decision: DecisionRow, staffId: string, statement: string) {
    const { action } = decision;
    if (action === 'retirar')
      await this.ctx.enforcers[row.origin]?.restore?.(row.target, row.targetId);
    if (ON_ACCOUNT.includes(action) && row.accountId)
      await this.ctx.accounts.reinstate(row.accountId);
    await this.ctx.db.insert(decisions).values({
      id: uuidv7(),
      caseId: row.id,
      action: 'sin-infraccion',
      ground: decision.ground,
      statement,
      automatedDetection: row.detection === 'automatica',
      staffId,
      decidedAt: this.ctx.clock.now(),
    });
  }

  /** La de quien denunció prospera: el caso vuelve a la cola para una decisión nueva. */
  private async reopen(row: CaseRow) {
    const [open] = await this.ctx.db.select({ id: cases.id }).from(cases).where(openCaseOf(row));
    // Si ya hay otro caso abierto sobre lo mismo (denuncias nuevas), se decide en ese.
    await this.ctx.db
      .update(cases)
      .set(open ? { priority: 1 } : { status: 'abierto', closedAt: null, priority: 1 })
      .where(eq(cases.id, open?.id ?? row.id));
  }

  private async involved(row: CaseRow, accountId: string): Promise<boolean> {
    if (row.accountId === accountId) return true;
    const [mine] = await this.ctx.db
      .select({ id: reports.id })
      .from(reports)
      .where(and(eq(reports.caseId, row.id), eq(reports.reporterId, accountId)))
      .limit(1);
    return mine !== undefined;
  }
}

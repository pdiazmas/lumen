import {
  actionFits,
  APPEAL_WINDOW_DAYS,
  LumenError,
  type AppealRequest,
  type AppealResolution,
  type DecisionAction,
  type DecisionRequest,
  type ModerationCase,
  type OpenAppeal,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { CaseService, openCaseOf, PRIORITY } from './cases';
import type { ModerationContext, ModerationDb } from './context';
import type { ReplyService } from './replies';
import { appeals, cases, decisions, reports } from './schema';

const ON_ACCOUNT: readonly DecisionAction[] = ['restringir', 'cerrar'];
const DAY_MS = 86_400_000;

type CaseRow = typeof cases.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;

const sameContent = (row: CaseRow) =>
  and(eq(cases.origin, row.origin), eq(cases.target, row.target), eq(cases.targetId, row.targetId));

async function lastDecision(db: ModerationDb, caseId: string): Promise<DecisionRow | undefined> {
  const [last] = await db
    .select()
    .from(decisions)
    .where(eq(decisions.caseId, caseId))
    .orderBy(desc(decisions.decidedAt), desc(decisions.id))
    .limit(1);
  return last;
}

/**
 * Tras prosperar una reclamación, no vuelve a decidir quien tomó o aprobó lo reclamado (art. 20.6),
 * aunque después haya otras.
 */
async function assertOtherPeople(db: ModerationDb, caseId: string, staffIds: string[]) {
  const [revoked] = await db
    .select({ id: appeals.id })
    .from(appeals)
    .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
    .where(
      and(
        eq(decisions.caseId, caseId),
        or(inArray(decisions.staffId, staffIds), inArray(decisions.approvedBy, staffIds)),
        eq(appeals.status, 'revocada'),
      ),
    )
    .limit(1);
  if (revoked) throw new LumenError('FORBIDDEN');
}

/** La última acción de cada caso que cumple `where`. */
async function actionsInForce(db: ModerationDb, row: CaseRow, where: SQL | undefined) {
  // De una en una por cuenta: dos casos decididos a la vez no calculan la medida sin verse.
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${row.accountId ?? row.targetId}))`);
  const rows = await db
    .selectDistinctOn([decisions.caseId], { action: decisions.action })
    .from(decisions)
    .innerJoin(cases, eq(cases.id, decisions.caseId))
    .where(where)
    .orderBy(decisions.caseId, desc(decisions.decidedAt), desc(decisions.id));
  return rows.map(({ action }) => action);
}

/**
 * Decisiones del personal con su motivación (DSA art. 17) y reclamaciones internas (art. 20).
 * Siempre decide una persona; la reclamación la resuelve otra distinta de la que decidió.
 */
export class DecisionService {
  constructor(
    private readonly ctx: ModerationContext,
    private readonly cases: CaseService,
    private readonly replies: ReplyService,
  ) {}

  /**
   * Cierra el caso con una decisión nueva, que sustituye a la anterior si la hubo. El caso se
   * reserva antes de aplicar la medida: de dos decisiones a la vez solo vale una, y si la medida
   * falla no queda nada escrito. `approvedBy` es la segunda persona, cuando hace falta (SEG-56).
   */
  async decide(
    caseId: string,
    staffId: string,
    request: DecisionRequest,
    approvedBy: string | null = null,
  ): Promise<void> {
    // Si no existe, NOT_FOUND; que siga abierto lo decide la reserva.
    await this.cases.find(caseId);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(cases)
        .set({ status: 'resuelto', closedAt: now })
        .where(and(eq(cases.id, caseId), eq(cases.status, 'abierto')))
        .returning();
      if (!row) throw new LumenError('CONFLICT');
      this.assertPossible(row, request.action);
      await assertOtherPeople(tx, caseId, approvedBy ? [staffId, approvedBy] : [staffId]);
      const previous = await lastDecision(tx, caseId);
      await tx.insert(decisions).values({
        id: uuidv7(),
        caseId,
        ...request,
        automatedDetection: row.detection === 'automatica',
        staffId,
        approvedBy,
        decidedAt: now,
      });
      await this.enforce(tx, row, [request.action, previous?.action]);
    });
    await this.replies.decided(caseId, request.action);
  }

  /**
   * Restringe la cuenta mientras otra persona aprueba el cierre (SEG-56): protege ya y se puede
   * deshacer. Rechaza lo mismo que rechazaría la decisión.
   */
  async hold(caseId: string, staffId: string, { action }: DecisionRequest): Promise<void> {
    const row = await this.cases.find(caseId);
    if (row.status !== 'abierto') throw new LumenError('CONFLICT');
    this.assertPossible(row, action);
    await assertOtherPeople(this.ctx.db, caseId, [staffId]);
    await this.ctx.db.transaction((tx) => this.measureAccount(tx, row, ['restringir']));
  }

  /** El cierre no se aprobó: la cuenta queda como manden las decisiones vigentes. */
  async release(caseId: string): Promise<void> {
    const row = await this.cases.find(caseId);
    await this.ctx.db.transaction((tx) => this.measureAccount(tx, row));
  }

  /**
   * Devuelve a la cola un caso decidido por error (USO-08). La medida sigue puesta hasta la
   * decisión nueva, que la mantiene, la cambia o la deshace. Con una reclamación pendiente no se
   * reabre: resolverla ya es la forma de cambiarla, y la hace otra persona.
   */
  async reopen(caseId: string): Promise<void> {
    const row = await this.cases.find(caseId);
    if (row.status !== 'resuelto' || !(await lastDecision(this.ctx.db, caseId)))
      throw new LumenError('CONFLICT');
    const [claimed] = await this.ctx.db
      .select({ id: appeals.id })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(and(eq(decisions.caseId, caseId), eq(appeals.status, 'abierta')))
      .limit(1);
    if (claimed) throw new LumenError('CONFLICT');
    await this.backToQueue(this.ctx.db, row);
  }

  /** Reclama la persona afectada o quien denunció, una vez por decisión y dentro de plazo. */
  async appeal(accountId: string, caseId: string, { text }: AppealRequest): Promise<string> {
    const row = await this.cases.find(caseId);
    const decision = await lastDecision(this.ctx.db, caseId);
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
  async openAppeals(): Promise<OpenAppeal[]> {
    const rows = await this.ctx.db
      .select({ id: appeals.id, createdAt: appeals.createdAt, case: cases })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .innerJoin(cases, eq(cases.id, decisions.caseId))
      .where(eq(appeals.status, 'abierta'))
      .orderBy(appeals.createdAt);
    const summaries = await this.cases.withCounts(rows.map((r) => r.case));
    return rows.map(({ id, createdAt }, i) => ({
      id,
      createdAt: createdAt.toISOString(),
      case: summaries[i]!,
    }));
  }

  /** El caso de una reclamación abierta, para comprobar el acceso y anotarlo antes de resolver. */
  async caseOfAppeal(appealId: string): Promise<ModerationCase> {
    const { appeal, decision } = await this.findAppeal(appealId);
    if (appeal.status !== 'abierta') throw new LumenError('CONFLICT');
    return this.cases.summary(decision.caseId);
  }

  async resolveAppeal(
    appealId: string,
    staffId: string,
    { outcome, resolution }: AppealResolution,
  ) {
    const { appeal, decision } = await this.findAppeal(appealId);
    if (appeal.status !== 'abierta') throw new LumenError('CONFLICT');
    if ([decision.staffId, decision.approvedBy].includes(staffId))
      throw new LumenError('FORBIDDEN');
    const row = await this.cases.find(decision.caseId);
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const resolved = await tx
        .update(appeals)
        .set({
          status: outcome,
          resolution,
          resolvedBy: staffId,
          resolvedAt: now,
        })
        .where(and(eq(appeals.id, appealId), eq(appeals.status, 'abierta')))
        .returning({ id: appeals.id });
      if (resolved.length === 0) throw new LumenError('CONFLICT');
      if (outcome !== 'revocada') return;
      // Si después hubo otra decisión, la reclamada ya no se puede deshacer sola: se decide de nuevo.
      const current = (await lastDecision(tx, row.id))?.id === decision.id;
      if (current && appeal.accountId === row.accountId)
        await this.revert(tx, row, decision, staffId, resolution, now);
      else await this.backToQueue(tx, row);
    });
  }

  private async findAppeal(appealId: string) {
    const [found] = await this.ctx.db
      .select({ appeal: appeals, decision: decisions })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(eq(appeals.id, appealId));
    if (!found) throw new LumenError('NOT_FOUND');
    return found;
  }

  private assertPossible(row: CaseRow, action: DecisionAction) {
    const enforceable = action !== 'retirar' || !!this.ctx.enforcers[row.origin]?.remove;
    if (!enforceable || !actionFits(action, row)) throw new LumenError('VALIDATION_FAILED');
  }

  /**
   * Deja el contenido y la cuenta como mandan las decisiones vigentes: la última de cada caso. Una
   * misma cuenta puede tener varios casos, y la medida más grave no la tapa ni la levanta otro.
   * `changed` son las acciones que entran o salen, para no tocar lo que no cambia.
   */
  private async enforce(
    tx: ModerationDb,
    row: CaseRow,
    changed: readonly (DecisionAction | undefined)[],
  ) {
    const enforcer = this.ctx.enforcers[row.origin];
    if (changed.includes('retirar') || enforcer?.hidesOnReports) {
      const inForce = await actionsInForce(tx, row, sameContent(row));
      // Lo que las denuncias habían retirado solas no vuelve si se cierra o restringe a su cuenta.
      const measures = enforcer?.hidesOnReports ? ['retirar', ...ON_ACCOUNT] : ['retirar'];
      if (inForce.some((action) => measures.includes(action)))
        await enforcer?.remove?.(row.target, row.targetId);
      else await enforcer?.restore?.(row.target, row.targetId);
    }
    if (changed.some((action) => action && ON_ACCOUNT.includes(action)))
      await this.measureAccount(tx, row);
  }

  /** La medida más grave de las decisiones vigentes sobre la cuenta, más las de `extra`. */
  private async measureAccount(tx: ModerationDb, row: CaseRow, extra: DecisionAction[] = []) {
    if (!row.accountId) return;
    const decided = await actionsInForce(tx, row, eq(cases.accountId, row.accountId));
    const inForce = [...decided, ...extra];
    if (inForce.includes('cerrar')) await this.ctx.accounts.close(row.accountId);
    else if (inForce.includes('restringir')) await this.ctx.accounts.restrict(row.accountId);
    else await this.ctx.accounts.reinstate(row.accountId);
  }

  /** La reclamación de la persona afectada prospera: se deshace la medida y se anota. */
  private async revert(
    tx: ModerationDb,
    row: CaseRow,
    { action, ground }: DecisionRow,
    staffId: string,
    statement: string,
    decidedAt: Date,
  ) {
    await tx.insert(decisions).values({
      id: uuidv7(),
      caseId: row.id,
      action: 'sin-infraccion',
      ground,
      statement,
      automatedDetection: row.detection === 'automatica',
      staffId,
      decidedAt,
    });
    await this.enforce(tx, row, [action]);
  }

  /** El caso vuelve a la cola para una decisión nueva. */
  private async backToQueue(tx: ModerationDb, row: CaseRow) {
    const [open] = await tx.select({ id: cases.id }).from(cases).where(openCaseOf(row));
    // Si ya hay otro caso abierto sobre lo mismo (denuncias nuevas), se decide en ese.
    const priority = sql`greatest(${cases.priority}, ${PRIORITY.urgent})`;
    await tx
      .update(cases)
      .set(open ? { priority } : { status: 'abierto', closedAt: null, priority })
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

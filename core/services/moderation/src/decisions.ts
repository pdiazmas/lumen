import {
  actionFits,
  APPEAL_WINDOW_DAYS,
  LumenError,
  REMOVABLE_TARGETS,
  type AppealRequest,
  type AppealResolution,
  type DecisionAction,
  type DecisionRequest,
  type ModerationCase,
  type OpenAppeal,
  type QueuedCase,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  CaseService,
  decisionsInForce,
  ON_ACCOUNT,
  openCaseOf,
  PRIORITY,
  sameContent,
} from './cases';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { ModerationContext, ModerationDb } from './context';
import type { ReplyService } from './replies';
import { appeals, cases, decisions, reports } from './schema';

const DAY_MS = 86_400_000;
const UNIQUE_VIOLATION = '23505';
/** Quien tuviera el caso abierto en el panel tiene que volver a leerlo antes de decidir. */
const NEXT_REVISION = sql`${cases.revision} + 1`;

type CaseRow = typeof cases.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;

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
 * De estos casos, los que no puede decidir ninguna de estas personas: tras prosperar una reclamación,
 * no vuelve a decidir quien tomó o aprobó lo reclamado (art. 20.6). Cuenta la última que prosperó: con
 * todas, dos reclamaciones dejarían a un equipo de dos sin nadie que pueda decidir (JOR-01).
 */
async function barredFor(db: ModerationDb, caseIds: string[], staffIds: string[]) {
  const rows = await db
    .selectDistinctOn([decisions.caseId], {
      id: decisions.caseId,
      by: decisions.staffId,
      approvedBy: decisions.approvedBy,
    })
    .from(appeals)
    .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
    .where(and(inArray(decisions.caseId, caseIds), eq(appeals.status, 'revocada')))
    .orderBy(decisions.caseId, desc(appeals.resolvedAt));
  const barred = rows.filter(({ by, approvedBy }) =>
    [by, approvedBy].some((id) => id !== null && staffIds.includes(id)),
  );
  return new Set(barred.map(({ id }) => id));
}

async function assertOtherPeople(db: ModerationDb, caseId: string, staffIds: string[]) {
  if ((await barredFor(db, [caseId], staffIds)).size) throw new LumenError('FORBIDDEN');
}

/** Las decisiones que mandan en los casos que cumplen `where`. */
async function lockedInForce(db: ModerationDb, row: CaseRow, where: SQL | undefined) {
  // De una en una por cuenta: dos casos decididos a la vez no calculan la medida sin verse.
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${row.accountId ?? row.targetId}))`);
  return decisionsInForce(db, where);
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
   * falla no queda nada escrito. `approvedBy` es la segunda persona, cuando hace falta (SEG-56), y
   * `seen`, la `revision` del caso que leyó quien decide: si ha llegado algo más, CONFLICT.
   */
  async decide(
    caseId: string,
    staffId: string,
    request: DecisionRequest,
    { approvedBy = null, seen }: { approvedBy?: string | null; seen?: number } = {},
  ): Promise<void> {
    const now = this.ctx.clock.now();
    await this.measure(caseId, async (tx) => {
      const row = await this.reserve(
        tx,
        caseId,
        { held: !!approvedBy, seen },
        {
          status: 'resuelto',
          closedAt: now,
          heldAt: null,
          heldRevision: null,
        },
      );
      this.assertPossible(row, request.action);
      await assertOtherPeople(tx, caseId, approvedBy ? [staffId, approvedBy] : [staffId]);
      await this.record(tx, row, request, staffId, approvedBy);
    });
    await this.replies.decided(caseId, request.action);
  }

  /**
   * Hace en una transacción algo que cambia medidas. La cuenta y el contenido están en otras bases y
   * no se deshacen con ella: si falla, se vuelven a dejar como mandan las decisiones que hay (CAR-02).
   */
  private async measure(caseId: string, work: (tx: ModerationDb) => Promise<void>) {
    // Si no existe, NOT_FOUND; que siga abierto lo decide la reserva.
    const row = await this.cases.find(caseId);
    await this.ctx.db.transaction(work).catch(async (error: unknown) => {
      // Un error nuestro sale antes de tocar nada.
      if (!(error instanceof LumenError))
        await this.ctx.db.transaction((tx) => this.enforce(tx, row)).catch(() => undefined);
      throw error;
    });
  }

  /**
   * Toma un caso abierto, con un cierre pendiente (`held`) o sin él, y sin nada que no haya leído
   * quien decide (`seen`); si ya no está así, CONFLICT.
   */
  private async reserve(
    tx: ModerationDb,
    caseId: string,
    { held, seen }: { held: boolean; seen: number | undefined },
    change: PgUpdateSetSource<typeof cases>,
  ): Promise<CaseRow> {
    const waiting = held ? isNotNull(cases.heldAt) : isNull(cases.heldAt);
    const read = seen === undefined ? undefined : eq(cases.revision, seen);
    const [row] = await tx
      .update(cases)
      .set(change)
      .where(and(eq(cases.id, caseId), eq(cases.status, 'abierto'), waiting, read))
      .returning();
    if (!row) throw new LumenError('CONFLICT');
    return row;
  }

  /** Escribe la decisión, que sustituye a la anterior, y deja las medidas como toca. */
  private async record(
    tx: ModerationDb,
    row: CaseRow,
    request: DecisionRequest,
    staffId: string,
    approvedBy: string | null,
  ) {
    await tx.insert(decisions).values({
      id: uuidv7(),
      caseId: row.id,
      ...request,
      automatedDetection: row.detection === 'automatica',
      staffId,
      approvedBy,
      decidedAt: this.ctx.clock.now(),
    });
    await this.enforce(tx, row);
  }

  /**
   * Un cierre que tiene que aprobar otra persona (SEG-56). Mientras tanto la cuenta queda restringida
   * con una decisión como las demás: la persona ve los motivos y puede reclamar.
   */
  async hold(
    caseId: string,
    staffId: string,
    request: DecisionRequest,
    seen?: number,
  ): Promise<void> {
    await this.measure(caseId, async (tx) => {
      const heldAt = this.ctx.clock.now();
      const held = { heldAt, heldRevision: sql`${cases.revision}` };
      const row = await this.reserve(tx, caseId, { held: false, seen }, held);
      this.assertPossible(row, request.action);
      await assertOtherPeople(tx, caseId, [staffId]);
      // Si este mismo caso ya la tenía cerrada, sigue cerrada.
      if ((await lastDecision(tx, caseId))?.action !== 'cerrar')
        await this.record(tx, row, { ...request, action: 'restringir' }, staffId, null);
    });
  }

  /** El cierre no se aprobó: el caso sigue en la cola y la restricción, hasta la nueva decisión. */
  async release(caseId: string): Promise<void> {
    await this.ctx.db
      .update(cases)
      .set({ heldAt: null, heldRevision: null, revision: NEXT_REVISION })
      .where(eq(cases.id, caseId));
  }

  /**
   * Devuelve a la cola un caso decidido por error (USO-08). La medida sigue puesta hasta la
   * decisión nueva, que la mantiene, la cambia o la deshace. Con una reclamación pendiente no se
   * reabre: resolverla ya es la forma de cambiarla, y la hace otra persona. Devuelve el caso que
   * queda en la cola: si había otro abierto de lo mismo, es ese.
   */
  async reopen(caseId: string): Promise<string> {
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
    return this.backToQueue(this.ctx.db, row);
  }

  /**
   * La verificación que daba a alguien por menor era un error (ESP9-03): quien tenga abierto su caso
   * lo tiene que volver a leer antes de decidir, y si ya se le puso una medida, vuelve a la cola. Con
   * una reclamación pendiente no hace falta: ya la va a mirar otra persona.
   */
  async minorCorrected(accountId: string): Promise<void> {
    const about = and(
      eq(cases.accountId, accountId),
      eq(cases.origin, 'nucleo'),
      eq(cases.target, 'cuenta'),
      eq(cases.reason, 'menor'),
    );
    await this.ctx.db
      .update(cases)
      .set({ revision: NEXT_REVISION })
      .where(and(about, eq(cases.status, 'abierto')));
    for (const { id, action } of await decisionsInForce(this.ctx.db, about)) {
      if (!ON_ACCOUNT.includes(action)) continue;
      await this.reopen(id).catch((error: unknown) => {
        if (!(error instanceof LumenError && error.code === 'CONFLICT')) throw error;
      });
    }
  }

  /**
   * Reclama la persona afectada o quien denunció, una vez por decisión y dentro de plazo. Repetir el
   * mismo envío no es otra reclamación, y una decisión que no ha leído no se reclama.
   */
  async appeal(
    accountId: string,
    caseId: string,
    { text, id = uuidv7(), decidedAt }: AppealRequest,
  ): Promise<string> {
    const [repeated] = await this.ctx.db
      .select({ id: appeals.id })
      .from(appeals)
      .where(and(eq(appeals.id, id), eq(appeals.accountId, accountId)));
    if (repeated) return id;
    const row = await this.cases.find(caseId);
    const decision = await lastDecision(this.ctx.db, caseId);
    if (!decision || !(await this.involved(row, accountId))) throw new LumenError('NOT_FOUND');
    if (decidedAt && new Date(decidedAt).getTime() !== decision.decidedAt.getTime())
      throw new LumenError('CONFLICT');
    // Darle la razón no le quita nada que reclamar; quien denunció sí puede (JOR-02).
    if (row.accountId === accountId && decision.action === 'sin-infraccion')
      throw new LumenError('CONFLICT');
    const deadline = decision.decidedAt.getTime() + APPEAL_WINDOW_DAYS * DAY_MS;
    if (this.ctx.clock.now().getTime() > deadline) throw new LumenError('CONFLICT');
    const inserted = await this.ctx.db
      .insert(appeals)
      .values({ id, decisionId: decision.id, accountId, text, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing()
      .returning({ id: appeals.id });
    if (inserted.length === 0) throw new LumenError('CONFLICT');
    return id;
  }

  /** Los casos de una lista, con si `staffId` los puede decidir. */
  async withMine(staffId: string, items: ModerationCase[]): Promise<QueuedCase[]> {
    const ids = items.map(({ id }) => id);
    const barred = await barredFor(this.ctx.db, ids, [staffId]);
    return items.map((item) => ({ ...item, mine: !barred.has(item.id) }));
  }

  /** Reclamaciones abiertas, la más antigua primero, y si `staffId` las puede resolver. */
  async openAppeals(staffId: string): Promise<OpenAppeal[]> {
    const rows = await this.ctx.db
      .select({
        id: appeals.id,
        createdAt: appeals.createdAt,
        case: cases,
        decidedBy: decisions.staffId,
        approvedBy: decisions.approvedBy,
      })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .innerJoin(cases, eq(cases.id, decisions.caseId))
      .where(eq(appeals.status, 'abierta'))
      .orderBy(appeals.createdAt);
    const summaries = await this.cases.withCounts(rows.map((r) => r.case));
    return rows.map(({ id, createdAt, decidedBy, approvedBy }, i) => ({
      id,
      createdAt: createdAt.toISOString(),
      case: summaries[i]!,
      mine: ![decidedBy, approvedBy].includes(staffId),
    }));
  }

  /** El caso de una reclamación abierta, para comprobar el acceso y anotarlo antes de resolver. */
  async caseOfAppeal(appealId: string): Promise<ModerationCase> {
    const { appeal, decision } = await this.findAppeal(appealId);
    if (appeal.status !== 'abierta') throw new LumenError('CONFLICT');
    return this.cases.summary(decision.caseId);
  }

  /** Devuelve quién reclamaba, para avisarle si no puede ver el centro de avisos. */
  async resolveAppeal(
    appealId: string,
    staffId: string,
    { outcome, resolution }: AppealResolution,
  ): Promise<string> {
    const { appeal, decision } = await this.findAppeal(appealId);
    if (appeal.status !== 'abierta') throw new LumenError('CONFLICT');
    if ([decision.staffId, decision.approvedBy].includes(staffId))
      throw new LumenError('FORBIDDEN');
    const row = await this.cases.find(decision.caseId);
    const now = this.ctx.clock.now();
    await this.measure(row.id, async (tx) => {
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
        await this.revert(tx, row, decision.ground, staffId, resolution, now);
      else await this.backToQueue(tx, row);
    });
    return appeal.accountId;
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
   * misma cuenta puede tener varios casos, y la medida más grave no la tapa ni la levanta otro. Se
   * repasa todo siempre: así se corrige también lo que otra vez quedó a medias.
   */
  private async enforce(tx: ModerationDb, row: CaseRow) {
    const enforcer = this.ctx.enforcers[row.origin];
    if (REMOVABLE_TARGETS.includes(row.target)) {
      const inForce = await lockedInForce(tx, row, sameContent(row));
      // Lo que las denuncias habían retirado solas no vuelve si se cierra o restringe a su cuenta.
      const measures = [
        'retirar',
        ...(enforcer?.hidesOnReports ? ON_ACCOUNT : []),
        ...(enforcer?.removesOnClose ? ['cerrar'] : []),
      ];
      if (inForce.some(({ action }) => measures.includes(action)))
        await enforcer?.remove?.(row.target, row.targetId);
      else await enforcer?.restore?.(row.target, row.targetId);
    }
    if (row.accountId) {
      const inForce = await lockedInForce(tx, row, eq(cases.accountId, row.accountId));
      const closings = inForce.filter(({ action }) => action === 'cerrar');
      const fraud = closings.some(({ reason }) => reason === 'fraude');
      if (closings.length) await this.ctx.accounts.close(row.accountId, fraud);
      else if (inForce.some(({ action }) => action === 'restringir'))
        await this.ctx.accounts.restrict(row.accountId);
      else await this.ctx.accounts.reinstate(row.accountId);
    }
  }

  /**
   * La reclamación de la persona afectada prospera: se deshace la medida y se anota. Si había un
   * cierre propuesto, tampoco sigue adelante. Si el caso tiene denuncias que nadie ha leído, vuelve a
   * la cola: esta reclamación no iba de ellas.
   */
  private async revert(
    tx: ModerationDb,
    row: CaseRow,
    ground: DecisionRow['ground'],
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
    const read = or(eq(cases.status, 'resuelto'), eq(cases.heldRevision, cases.revision));
    await tx
      .update(cases)
      .set({
        status: sql`case when ${read} then 'resuelto' else 'abierto' end`,
        closedAt: sql`case when ${read} then ${decidedAt.toISOString()}::timestamptz end`,
        ...{ heldAt: null, heldRevision: null, revision: NEXT_REVISION },
      })
      .where(eq(cases.id, row.id));
    await this.enforce(tx, row);
  }

  /**
   * El caso vuelve a la cola para una decisión nueva, también si esperaba a que se aprobara un cierre;
   * devuelve el que queda en ella.
   */
  private async backToQueue(tx: ModerationDb, row: CaseRow): Promise<string> {
    const [open] = await tx
      .select({ id: cases.id })
      .from(cases)
      .where(and(openCaseOf(row), ne(cases.id, row.id)));
    // Si ya hay otro caso abierto sobre lo mismo (denuncias nuevas), se decide en ese (RED-01).
    if (open)
      await tx
        .update(cases)
        .set({ joinedTo: open.id, joinedAt: this.ctx.clock.now() })
        .where(eq(cases.id, row.id));
    const queued = {
      priority: sql`greatest(${cases.priority}, ${PRIORITY.urgent})`,
      revision: NEXT_REVISION,
    };
    const id = open?.id ?? row.id;
    await tx
      .update(cases)
      .set(
        open
          ? queued
          : {
              ...queued,
              ...{ status: 'abierto', closedAt: null, heldAt: null, heldRevision: null },
            },
      )
      .where(eq(cases.id, id))
      .catch((error: Error) => {
        // Alguien ha abierto otro de lo mismo en ese instante: solo cabe uno.
        const { code } = (error.cause ?? {}) as { code?: string };
        throw code === UNIQUE_VIOLATION ? new LumenError('CONFLICT') : error;
      });
    return id;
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

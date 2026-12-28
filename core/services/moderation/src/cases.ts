import type {
  DecisionAction,
  CaseDetail,
  CaseEvidence,
  Decision,
  ModerationCase,
  ModerationQueue,
  OpenedMedia,
  StaffAppeal,
} from '@lumen/contracts';
import { APPEAL_WINDOW_DAYS, LumenError } from '@lumen/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  min,
  ne,
  or,
  notExists,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { ModerationContext, ModerationDb } from './context';
import { appeals, cases, decisions, notices, reports } from './schema';

type CaseRow = typeof cases.$inferSelect;
type DecisionRow = typeof decisions.$inferSelect;

const DAY_MS = 86_400_000;
/** Orden de la cola: lo que afecta a menores antes que nada y luego lo urgente. */
export const PRIORITY = { normal: 0, urgent: 1, minor: 2 } as const;
/** Lo más que devuelve de una vez la cola; el total va aparte. */
const QUEUE_PAGE = 100;
const RESOLVED_PAGE = 50;

/**
 * Cada prioridad por antigüedad, con los avisos sin contenido identificado al final de la suya: el
 * formulario es público y no puede tapar lo que denuncian las personas de LUMEN.
 */
const unidentified = sql`(${cases.target} = 'enlace')`;
const QUEUE_ORDER = [desc(cases.priority), asc(unidentified), asc(cases.openedAt), asc(cases.id)];

/**
 * Dónde acabó una página: la posición del último caso y no solo su número, porque para la siguiente
 * puede haberse decidido, vinculado a otro o vuelto urgente (CON-04).
 */
const cursorOf = ({ priority, target, openedAt, id }: CaseRow) =>
  [priority, Number(target === 'enlace'), openedAt.getTime(), id].join('.');
const CURSOR = /^(\d)\.([01])\.(\d{1,14})\.([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/;

function afterCursor(cursor: string) {
  const [, priority, last, openedAt, id] = CURSOR.exec(cursor) ?? [];
  if (!id) throw new LumenError('VALIDATION_FAILED');
  const opened = new Date(Number(openedAt)).toISOString();
  return sql`(-${cases.priority}, ${unidentified}, ${cases.openedAt}, ${cases.id}) > (${-Number(priority)}::int, ${last === '1'}::boolean, ${opened}::timestamptz, ${id}::uuid)`;
}

/**
 * Cuántas personas han denunciado. Los avisos sin cuenta pueden ser todos de la misma: suman uno.
 */
const people = sql<number>`(count(distinct ${reports.reporterId}) + max((${reports.reporterId} is null)::int))::int`;

export const caseRef = (seq: number) => `M-${seq}`;

/** El caso abierto sobre un contenido, si lo hay: solo puede haber uno a la vez. */
export const openCaseOf = (t: Pick<CaseRow, 'origin' | 'target' | 'targetId'>) =>
  and(
    eq(cases.origin, t.origin),
    eq(cases.target, t.target),
    eq(cases.targetId, t.targetId),
    eq(cases.status, 'abierto'),
  );

/** Los casos, abiertos o no, sobre el mismo contenido. */
export const sameContent = (row: CaseRow) =>
  and(eq(cases.origin, row.origin), eq(cases.target, row.target), eq(cases.targetId, row.targetId));

/** Las medidas que recaen en la cuenta y no en un contenido. */
export const ON_ACCOUNT: readonly DecisionAction[] = ['restringir', 'cerrar'];

/**
 * La decisión vigente de cada caso que cumple `where`: la última, salvo que la haya sustituido la del
 * caso al que se unió.
 */
export function decisionsInForce(db: ModerationDb, where: SQL | undefined) {
  const later = alias(decisions, 'later');
  return db
    .selectDistinctOn([decisions.caseId], {
      id: decisions.caseId,
      seq: cases.seq,
      action: decisions.action,
      accountId: cases.accountId,
      reason: cases.reason,
      joinedTo: cases.joinedTo,
    })
    .from(decisions)
    .innerJoin(cases, eq(cases.id, decisions.caseId))
    .where(
      and(
        where,
        notExists(
          db
            .select({ id: later.id })
            .from(later)
            .where(
              and(
                eq(later.caseId, cases.joinedTo),
                gte(later.decidedAt, cases.joinedAt),
                lte(decisions.decidedAt, cases.joinedAt),
              ),
            ),
        ),
      ),
    )
    .orderBy(decisions.caseId, desc(decisions.decidedAt), desc(decisions.id));
}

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

/** Una página de la cola, sin saber quién la mira. */
type CaseQueue = Omit<ModerationQueue, 'cases'> & { cases: ModerationCase[] };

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

  /**
   * Casos abiertos, urgentes primero y luego por antigüedad (d-adm-moderacion). Los que esperan a
   * que otra persona apruebe un cierre no: tienen su lista. `after` es el `next` de la página anterior.
   */
  async queue(origin?: ModerationCase['origin'], after?: string): Promise<CaseQueue> {
    const where = and(
      eq(cases.status, 'abierto'),
      isNull(cases.heldAt),
      origin ? eq(cases.origin, origin) : undefined,
    );
    const total = await this.ctx.db.$count(cases, where);
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(and(where, after ? afterCursor(after) : undefined))
      .orderBy(...QUEUE_ORDER)
      .limit(QUEUE_PAGE + 1);
    const page = rows.slice(0, QUEUE_PAGE);
    return {
      cases: await this.withCounts(page),
      total,
      next: rows.length > QUEUE_PAGE ? cursorOf(page.at(-1)!) : null,
    };
  }

  /** Los últimos decididos, por si hay que reabrir uno. */
  async resolved(): Promise<(ModerationCase & { decision: DecisionRow })[]> {
    const rows = await this.ctx.db
      .select()
      .from(cases)
      .where(
        and(
          eq(cases.status, 'resuelto'),
          exists(
            this.ctx.db
              .select({ id: decisions.id })
              .from(decisions)
              .where(eq(decisions.caseId, cases.id)),
          ),
        ),
      )
      .orderBy(desc(cases.closedAt))
      .limit(RESOLVED_PAGE);
    const last = await this.ctx.db
      .selectDistinctOn([decisions.caseId])
      .from(decisions)
      .where(
        inArray(
          decisions.caseId,
          rows.map(({ id }) => id),
        ),
      )
      .orderBy(decisions.caseId, desc(decisions.decidedAt), desc(decisions.id));
    const decisionOf = new Map(last.map((decision) => [decision.caseId, decision]));
    const summaries = await this.withCounts(rows);
    return summaries.map((item) => ({ ...item, decision: decisionOf.get(item.id)! }));
  }

  /** El caso de un número M-n: el suyo o el que se le dio a quien avisó y ahora está en otro. */
  async byRef(seq: number): Promise<string> {
    const [row] = await this.ctx.db
      .select({ id: cases.id })
      .from(cases)
      .leftJoin(notices, and(eq(notices.caseId, cases.id), eq(notices.ref, seq)))
      .where(or(eq(cases.seq, seq), eq(notices.ref, seq)))
      .orderBy(asc(sql`${notices.ref} is null`))
      .limit(1);
    if (!row) throw new LumenError('NOT_FOUND');
    return row.id;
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

  /** Personas que han denunciado a cada cuenta (d-adm-usuarios). */
  async reportCounts(accountIds: string[]): Promise<Map<string, number>> {
    if (accountIds.length === 0) return new Map();
    const rows = await this.ctx.db
      .select({ accountId: cases.accountId, n: people })
      .from(reports)
      .innerJoin(cases, eq(cases.id, reports.caseId))
      .where(inArray(cases.accountId, accountIds))
      .groupBy(cases.accountId);
    return new Map(rows.map((r) => [r.accountId!, r.n]));
  }

  /** De estas cuentas, las que tienen una medida en vigor, sobre ellas o sobre algo suyo. */
  async measured(accountIds: string[]): Promise<Set<string>> {
    const inForce = await decisionsInForce(this.ctx.db, inArray(cases.accountId, accountIds));
    return new Set(
      inForce.flatMap(({ action, accountId }) =>
        accountId && action !== 'sin-infraccion' ? [accountId] : [],
      ),
    );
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
    const [[summary], evidence, received, reasons, history, elsewhere, previous, quotes] =
      await Promise.all([
        this.withCounts([row]),
        this.evidence(row),
        this.ctx.db
          .select({ url: notices.url, explanation: notices.explanation, seq: notices.ref })
          .from(notices)
          .where(eq(notices.caseId, caseId))
          .orderBy(asc(notices.createdAt)),
        this.ctx.db
          .select({ reason: reports.reason, reports: people })
          .from(reports)
          .where(eq(reports.caseId, caseId))
          .groupBy(reports.reason)
          .orderBy(desc(people), asc(reports.reason)),
        this.decisions(caseId),
        this.elsewhere(row),
        this.previous(row),
        this.ctx.db
          .selectDistinct({ quote: sql<string>`${reports.quote}` })
          .from(reports)
          .where(and(eq(reports.caseId, caseId), isNotNull(reports.quote))),
      ]);
    return {
      case: summary!,
      evidence,
      changedFrom: quotes.map(({ quote }) => quote).filter((quote) => quote !== evidence.text),
      notices: received.map(({ seq, ...notice }) => ({ ...notice, ref: caseRef(seq ?? row.seq) })),
      reasons,
      decisions: history.map((d) => ({
        ...toDecision(d),
        id: d.id,
        staffId: d.staffId,
        approvedBy: d.approvedBy,
      })),
      appeals: await this.appeals(row, history),
      revision: row.revision,
      elsewhere,
      previous,
    };
  }

  /** Las medidas que otros casos mantienen sobre este contenido o sobre su cuenta. */
  private async elsewhere(row: CaseRow) {
    const others = (where: SQL | undefined) =>
      decisionsInForce(this.ctx.db, and(where, ne(cases.id, row.id)));
    const [onContent, onAccount] = await Promise.all([
      others(sameContent(row)),
      row.accountId ? others(eq(cases.accountId, row.accountId)) : [],
    ]);
    return [
      ...onContent.filter(({ action }) => action === 'retirar'),
      ...onAccount.filter(({ action }) => ON_ACCOUNT.includes(action)),
    ].map(({ id, seq, action, joinedTo }) => ({
      ...{ id, ref: caseRef(seq), action },
      // Se reabrió y se unió a este: lo que se decida aquí sustituye a lo suyo.
      joined: joinedTo === row.id,
    }));
  }

  /** Lo ya decidido sobre el mismo contenido: una denuncia repetida se lee de otra manera. */
  private async previous(row: CaseRow) {
    const { db } = this.ctx;
    const before = await db
      .select({ id: cases.id })
      .from(cases)
      .where(and(sameContent(row), ne(cases.id, row.id), eq(cases.status, 'resuelto')));
    if (!before.length) return { cases: 0, dismissed: 0, sameReporter: false };
    const ids = before.map(({ id }) => id);
    const [measured, again] = await Promise.all([
      decisionsInForce(db, inArray(cases.id, ids)),
      db.$count(
        reports,
        and(
          inArray(reports.caseId, ids),
          inArray(
            reports.reporterId,
            db
              .select({ id: sql`${reports.reporterId}` })
              .from(reports)
              .where(and(eq(reports.caseId, row.id), isNotNull(reports.reporterId))),
          ),
        ),
      ),
    ]);
    const kept = new Set(
      measured.filter(({ action }) => action !== 'sin-infraccion').map(({ id }) => id),
    );
    return { cases: ids.length, dismissed: ids.length - kept.size, sameReporter: again > 0 };
  }

  /** Una foto o un vídeo de las pruebas de este caso, y de ningún otro sitio. */
  async evidenceMedia(caseId: string, mediaId: string): Promise<OpenedMedia> {
    const row = await this.find(caseId);
    const { mediaIds } = await this.evidence(row);
    const opened =
      mediaIds.includes(mediaId) && this.ctx.enforcers[row.origin]?.openEvidence?.(mediaId);
    if (!opened) throw new LumenError('NOT_FOUND');
    return opened;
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

  /** A quién afecta un caso: la persona denunciada, quienes la denunciaron y quienes reclamaron. */
  async parties(caseId: string): Promise<string[]> {
    return (await this.partiesOf([await this.find(caseId)])).map(({ id }) => id);
  }

  /** Lo mismo de varios casos a la vez, para no enseñar en una cola los de quien la mira. */
  async partiesOf(
    items: Pick<ModerationCase, 'id' | 'accountId'>[],
  ): Promise<{ caseId: string; id: string }[]> {
    if (items.length === 0) return [];
    const ids = items.map((item) => item.id);
    const reporters = await this.ctx.db
      .select({ caseId: reports.caseId, id: reports.reporterId })
      .from(reports)
      .where(inArray(reports.caseId, ids));
    const claimants = await this.ctx.db
      .select({ caseId: decisions.caseId, id: appeals.accountId })
      .from(appeals)
      .innerJoin(decisions, eq(decisions.id, appeals.decisionId))
      .where(inArray(decisions.caseId, ids));
    const accused = items.map(({ id: caseId, accountId: id }) => ({ caseId, id }));
    return [...accused, ...reporters, ...claimants].flatMap(({ caseId, id }) =>
      id === null ? [] : [{ caseId, id }],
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
      decisionId: a.decisionId,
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
      .select({ caseId: reports.caseId, n: people })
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

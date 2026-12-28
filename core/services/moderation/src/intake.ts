import {
  LumenError,
  type Detection,
  type IllegalContentNotice,
  type ModerationOrigin,
  type ModerationReason,
  type ModerationTarget,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { openCaseOf, PRIORITY } from './cases';
import { FLAG_THRESHOLD } from './classifier';
import type { ModerationContext, ModerationDb } from './context';
import { contentAt } from './links';
import type { ReplyService } from './replies';
import { cases, decisions, notices, reports } from './schema';

/** A qué apunta una denuncia: contenido o cuenta de un pilar, y la cuenta afectada. */
export interface ReportedTarget {
  origin: ModerationOrigin;
  target: ModerationTarget;
  targetId: string;
  /** Null si detrás no hay ninguna cuenta (las empresas de prueba). */
  accountId: string | null;
}

export interface ReportInput extends ReportedTarget {
  reporterId: string;
  reason: ModerationReason;
  /** Id de la denuncia en el pilar, para enseñar sus pruebas al equipo. */
  sourceId: string | null;
  /** Texto que el servidor ya conoce (pie de foto, comentario, mensajes adjuntos). */
  text: string | null;
}

/** Motivos que van siempre primero en la cola. */
const URGENT: readonly ModerationReason[] = ['menor', 'acoso'];

const priorityOf = (reason: ModerationReason, urgent: boolean) =>
  reason === 'menor' ? PRIORITY.minor : urgent ? PRIORITY.urgent : PRIORITY.normal;

/**
 * Lo que cambia en un caso abierto cuando se le suma otra denuncia: manda el motivo más grave, para
 * que el equipo no lea «spam» donde han avisado de un menor (PRI-04), y consta si llegó un aviso.
 */
const joined = (reason: ModerationReason, detection: Detection, priority: number) =>
  ({
    priority: sql`greatest(${cases.priority}, ${priority})`,
    reason: sql<ModerationReason>`case when ${cases.priority} < ${priority} then ${reason} else ${cases.reason} end`,
    detection: sql<Detection>`case when ${cases.detection} = 'usuario' then ${detection} else ${cases.detection} end`,
    revision: sql`${cases.revision} + 1`,
  }) satisfies Partial<Record<keyof typeof cases.$inferInsert, SQL>>;

/** Entrada de casos: denuncias, revisión automática y avisos de la DSA (TRV-07, CUM-02). */
export class IntakeService {
  constructor(
    private readonly ctx: ModerationContext,
    private readonly replies: ReplyService,
  ) {}

  /** Suma la denuncia al caso abierto de ese contenido o abre uno. */
  async report(input: ReportInput): Promise<string> {
    const { reasons, score } = input.text
      ? await this.ctx.classifier.classifyText(input.text)
      : { reasons: [], score: 0 };
    const agrees = score >= FLAG_THRESHOLD && reasons.includes(input.reason);
    const urgent = agrees || URGENT.includes(input.reason);
    const quote = await this.saidNow(input);
    return this.ctx.db.transaction(async (tx) => {
      const { id: caseId } = await this.openCase(tx, input, input.reason, 'usuario', urgent);
      await tx
        .insert(reports)
        .values({
          id: uuidv7(),
          caseId,
          reporterId: input.reporterId,
          reason: input.reason,
          sourceId: input.sourceId,
          quote,
          createdAt: this.ctx.clock.now(),
        })
        .onConflictDoNothing();
      return caseId;
    });
  }

  /**
   * Lo que dice ahora lo denunciado, tal como se lo enseñará su pilar al equipo: quien lo escribió lo
   * puede cambiar después sin dejar rastro (REP9-04, RED10-01).
   */
  private async saidNow({ origin, target, targetId }: ReportedTarget): Promise<string | null> {
    const said = await this.ctx.enforcers[origin]?.evidence(target, targetId, []);
    return said?.text || null;
  }

  /**
   * Revisión automática de contenido nuevo (TRV-07). Solo abre caso para que lo mire una persona:
   * nada se retira sin decisión humana. Devuelve el caso, si lo abre.
   */
  async screen(target: ReportedTarget, text: string): Promise<string | null> {
    const { reasons, score } = await this.ctx.classifier.classifyText(text);
    const [reason] = reasons;
    if (!reason || score < FLAG_THRESHOLD) return null;
    return this.flag(target, reason);
  }

  /** Abre el caso de algo detectado sin que nadie lo denuncie. */
  async flag(target: ReportedTarget, reason: ModerationReason): Promise<string> {
    const { id } = await this.ctx.db.transaction((tx) =>
      this.openCase(tx, target, reason, 'automatica', URGENT.includes(reason)),
    );
    return id;
  }

  /**
   * Cuentas que la verificación da por menores, y desde cuándo: un caso para que una persona decida
   * qué hacer con cada una. Uno solo por resultado, aunque se resuelva: después no hay nada nuevo
   * que mirar. Lo que se decidió antes de saberlo, o sobre una denuncia o un aviso, no cuenta
   * (ESP9-02, REG10-01); un aviso aún abierto sí: el panel enseña en él cómo está la verificación.
   */
  async minors(found: { accountId: string; since: Date }[]): Promise<void> {
    if (!found.length) return;
    const told = await this.ctx.db
      .select({
        accountId: cases.accountId,
        detection: cases.detection,
        closedAt: cases.closedAt,
      })
      .from(cases)
      .where(
        and(
          inArray(
            cases.accountId,
            found.map(({ accountId }) => accountId),
          ),
          eq(cases.origin, 'nucleo'),
          eq(cases.target, 'cuenta'),
          eq(cases.reason, 'menor'),
          ne(cases.detection, 'usuario'),
        ),
      );
    const isTold = ({ accountId, since }: (typeof found)[number]) =>
      told.some(
        (c) =>
          c.accountId === accountId &&
          (!c.closedAt || (c.detection === 'automatica' && c.closedAt >= since)),
      );
    for (const { accountId } of found.filter((minor) => !isTold(minor))) {
      const target = {
        origin: 'nucleo',
        target: 'cuenta',
        targetId: accountId,
        accountId,
      } as const;
      await this.ctx.db.transaction((tx) => this.openCase(tx, target, 'menor', 'automatica', true));
    }
  }

  /**
   * Aviso de contenido ilegal de cualquiera, con o sin cuenta (DSA art. 16). Si la dirección lleva a
   * algo de LUMEN, el caso es de ese contenido y se puede retirar; si no, lo busca el equipo.
   */
  async notice(notice: IllegalContentNotice, reporterId: string | null): Promise<string> {
    const id = uuidv7();
    const now = this.ctx.clock.now();
    // Un aviso de abuso sexual infantil no espera entre los demás (PRI-04).
    const reason: ModerationReason = notice.childAbuse ? 'menor' : 'ilegal';
    const target = (await this.linked(notice.url)) ?? {
      origin: 'nucleo',
      target: 'enlace',
      targetId: id,
      accountId: null,
    };
    const opened = await this.ctx.db.transaction(async (tx) => {
      const { id: caseId, seq } = await this.openCase(tx, target, reason, 'aviso', true);
      await tx.insert(notices).values({
        id,
        caseId,
        url: notice.url,
        explanation: notice.explanation,
        name: notice.name,
        email: notice.email,
        language: notice.language,
        ref: seq,
        createdAt: now,
      });
      await tx.insert(reports).values({
        id: uuidv7(),
        caseId,
        reporterId,
        reason,
        sourceId: null,
        createdAt: now,
      });
      return caseId;
    });
    await this.replies.received(id);
    return opened;
  }

  /**
   * El equipo ha encontrado a qué se refiere un aviso cuya dirección no lo decía: el caso pasa a ser
   * de ese contenido. Si ya había uno abierto, el aviso se suma a él. Devuelve el que queda.
   */
  async link(caseId: string, url: string): Promise<string> {
    const target = await this.linked(url);
    if (!target) throw new LumenError('NOT_FOUND');
    return this.ctx.db.transaction(async (tx) => {
      const [row] = await tx.select().from(cases).where(eq(cases.id, caseId)).for('update');
      if (row?.target !== 'enlace' || row.status !== 'abierto') throw new LumenError('CONFLICT');
      const [open] = await tx.select({ id: cases.id }).from(cases).where(openCaseOf(target));
      if (!open) {
        await tx.update(cases).set(target).where(eq(cases.id, caseId));
        return caseId;
      }
      await tx.update(notices).set({ caseId: open.id }).where(eq(notices.caseId, caseId));
      await tx.update(reports).set({ caseId: open.id }).where(eq(reports.caseId, caseId));
      await tx
        .update(cases)
        .set(joined(row.reason, row.detection, row.priority))
        .where(eq(cases.id, open.id));
      // Si ya se decidió algo en él, queda cerrado con su historial; vacío, sobra.
      const decided = await tx.$count(decisions, eq(decisions.caseId, caseId));
      if (decided > 0)
        await tx
          .update(cases)
          .set({ status: 'resuelto', closedAt: this.ctx.clock.now() })
          .where(eq(cases.id, caseId));
      else await tx.delete(cases).where(eq(cases.id, caseId));
      return open.id;
    });
  }

  /** El contenido de LUMEN al que lleva una dirección, con su cuenta, si existe. */
  private async linked(url: string): Promise<ReportedTarget | null> {
    const content = contentAt(url, this.ctx.webHosts);
    if (!content) return null;
    const { origin, target, ref } = content;
    const owner =
      origin === 'nucleo'
        ? { accountId: await this.ctx.accountByUsername(ref) }
        : await this.ctx.enforcers[origin]?.ownerOf?.(target, ref);
    if (target === 'cuenta') {
      const accountId = owner?.accountId;
      return accountId ? { origin: 'nucleo', target, targetId: accountId, accountId } : null;
    }
    return owner ? { origin, target, targetId: ref, accountId: owner.accountId } : null;
  }

  /**
   * El caso abierto de ese contenido, con la fila bloqueada para que nadie lo cierre antes de sumar
   * la denuncia; o uno nuevo.
   */
  private async openCase(
    tx: ModerationDb,
    target: ReportedTarget,
    reason: ModerationReason,
    detection: Detection,
    urgent: boolean,
  ): Promise<{ id: string; seq: number }> {
    const priority = priorityOf(reason, urgent);
    const id = uuidv7();
    const { origin, target: kind, targetId, accountId } = target;
    const [row] = await tx
      .insert(cases)
      .values({
        id,
        origin,
        target: kind,
        targetId,
        accountId,
        reason,
        detection,
        priority,
        openedAt: this.ctx.clock.now(),
      })
      .onConflictDoUpdate({
        target: [cases.origin, cases.target, cases.targetId],
        targetWhere: eq(cases.status, sql`'abierto'`),
        set: joined(reason, detection, priority),
      })
      .returning({ id: cases.id, seq: cases.seq });
    return row!;
  }
}

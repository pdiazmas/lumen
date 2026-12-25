import type {
  Detection,
  IllegalContentNotice,
  ModerationOrigin,
  ModerationReason,
  ModerationTarget,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq, sql } from 'drizzle-orm';
import { PRIORITY } from './cases';
import { FLAG_THRESHOLD } from './classifier';
import type { ModerationContext, ModerationDb } from './context';
import { cases, notices, reports } from './schema';

/** A qué apunta una denuncia: contenido o cuenta de un pilar, y la cuenta afectada. */
export interface ReportedTarget {
  origin: ModerationOrigin;
  target: ModerationTarget;
  targetId: string;
  accountId: string;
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

/** Entrada de casos: denuncias, revisión automática y avisos de la DSA (TRV-07, CUM-02). */
export class IntakeService {
  constructor(private readonly ctx: ModerationContext) {}

  /** Suma la denuncia al caso abierto de ese contenido o abre uno. */
  async report(input: ReportInput): Promise<string> {
    const { reasons, score } = input.text
      ? await this.ctx.classifier.classifyText(input.text)
      : { reasons: [], score: 0 };
    const agrees = score >= FLAG_THRESHOLD && reasons.includes(input.reason);
    const urgent = agrees || URGENT.includes(input.reason);
    return this.ctx.db.transaction(async (tx) => {
      const caseId = await this.openCase(tx, input, input.reason, 'usuario', urgent);
      await tx
        .insert(reports)
        .values({
          id: uuidv7(),
          caseId,
          reporterId: input.reporterId,
          reason: input.reason,
          sourceId: input.sourceId,
          createdAt: this.ctx.clock.now(),
        })
        .onConflictDoNothing();
      return caseId;
    });
  }

  /**
   * Revisión automática de contenido nuevo (TRV-07). Solo abre caso para que lo mire una persona:
   * nada se retira sin decisión humana. Devuelve el caso, si lo abre.
   */
  async screen(target: ReportedTarget, text: string): Promise<string | null> {
    const { reasons, score } = await this.ctx.classifier.classifyText(text);
    const [reason] = reasons;
    if (!reason || score < FLAG_THRESHOLD) return null;
    return this.ctx.db.transaction((tx) =>
      this.openCase(tx, target, reason, 'automatica', URGENT.includes(reason)),
    );
  }

  /** Aviso de contenido ilegal de cualquiera, con o sin cuenta (DSA art. 16). */
  async notice(notice: IllegalContentNotice, reporterId: string | null): Promise<string> {
    const id = uuidv7();
    const now = this.ctx.clock.now();
    // Un aviso de abuso sexual infantil no espera entre los demás (PRI-04).
    const reason: ModerationReason = notice.childAbuse ? 'menor' : 'ilegal';
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(cases).values({
        id,
        origin: 'nucleo',
        target: 'enlace',
        targetId: id,
        accountId: null,
        reason,
        detection: 'aviso',
        priority: priorityOf(reason, true),
        openedAt: now,
      });
      await tx.insert(notices).values({
        id,
        caseId: id,
        url: notice.url,
        explanation: notice.explanation,
        name: notice.name,
        email: notice.email,
        createdAt: now,
      });
      await tx.insert(reports).values({
        id: uuidv7(),
        caseId: id,
        reporterId,
        reason,
        sourceId: null,
        createdAt: now,
      });
    });
    return id;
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
  ): Promise<string> {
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
        set: { priority: sql`greatest(${cases.priority}, ${priority})` },
      })
      .returning({ id: cases.id });
    return row!.id;
  }
}

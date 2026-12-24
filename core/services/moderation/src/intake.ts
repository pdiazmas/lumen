import type {
  Detection,
  IllegalContentNotice,
  ModerationOrigin,
  ModerationReason,
  ModerationTarget,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq } from 'drizzle-orm';
import { openCaseOf } from './cases';
import { FLAG_THRESHOLD } from './classifier';
import type { ModerationContext } from './context';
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
    const caseId = await this.openCase(input, input.reason, 'usuario', urgent);
    await this.ctx.db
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
  }

  /**
   * Revisión automática de contenido nuevo (TRV-07). Solo abre caso para que lo mire una persona:
   * nada se retira sin decisión humana. Devuelve el caso, si lo abre.
   */
  async screen(target: ReportedTarget, text: string): Promise<string | null> {
    const { reasons, score } = await this.ctx.classifier.classifyText(text);
    const [reason] = reasons;
    if (!reason || score < FLAG_THRESHOLD) return null;
    return this.openCase(target, reason, 'automatica', true);
  }

  /** Aviso de contenido ilegal de cualquiera, con o sin cuenta (DSA art. 16). */
  async notice(notice: IllegalContentNotice, reporterId: string | null): Promise<string> {
    const id = uuidv7();
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(cases).values({
        id,
        origin: 'nucleo',
        target: 'enlace',
        targetId: id,
        accountId: null,
        reason: 'ilegal',
        detection: 'aviso',
        priority: 1,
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
        reason: 'ilegal',
        sourceId: null,
        createdAt: now,
      });
    });
    return id;
  }

  private async openCase(
    target: ReportedTarget,
    reason: ModerationReason,
    detection: Detection,
    urgent: boolean,
  ): Promise<string> {
    const where = openCaseOf(target);
    const [open] = await this.ctx.db.select().from(cases).where(where);
    if (open) {
      if (urgent && open.priority === 0)
        await this.ctx.db.update(cases).set({ priority: 1 }).where(eq(cases.id, open.id));
      return open.id;
    }
    const id = uuidv7();
    await this.ctx.db
      .insert(cases)
      .values({
        ...target,
        id,
        reason,
        detection,
        priority: urgent ? 1 : 0,
        openedAt: this.ctx.clock.now(),
      })
      .onConflictDoNothing();
    // Si otra denuncia abrió el mismo caso a la vez, se usa el suyo.
    const [row] = await this.ctx.db.select({ id: cases.id }).from(cases).where(where);
    return row!.id;
  }
}

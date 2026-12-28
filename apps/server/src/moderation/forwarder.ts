import { FROM_REPORT_REASON, type ModerationReason, type ReviewReport } from '@lumen/contracts';
import type { Moderation, ReportedTarget, ReportInput } from '@lumen/moderation';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { MODERATION } from './tokens';

/**
 * Lleva a la cola común de moderación (TRV-22) lo que denuncian las personas en cada pilar y lo
 * que se publica, para la revisión automática (TRV-07). Sin moderación configurada, no hace nada.
 */
@Injectable()
export class ReportForwarder {
  constructor(@Optional() @Inject(MODERATION) private readonly moderation?: Moderation) {}

  async report(input: ReportInput): Promise<void> {
    await this.moderation?.intake.report(input);
  }

  /**
   * Algo de Comida o de la Tienda que se enseña sin decir de qué cuenta es, como una reseña: `said` es
   * lo que ese pilar sabe de ello.
   */
  async reportSaid(
    target: Omit<ReportedTarget, 'accountId'>,
    said: { accountId: string | null; text: string; sourceId?: string | null },
    reporterId: string,
    { reason }: ReviewReport,
  ): Promise<void> {
    await this.report({
      ...{ ...target, ...said, sourceId: said.sourceId ?? null },
      ...{ reporterId, reason: FROM_REPORT_REASON[reason] },
    });
  }

  /** Revisión automática de texto nuevo: solo abre caso, nunca retira nada. Dice si lo ha abierto. */
  async screen(target: ReportedTarget, text: string): Promise<boolean> {
    return !!text.trim() && !!(await this.moderation?.intake.screen(target, text));
  }

  /** Un pilar ha visto por su cuenta algo que tiene que mirar una persona. */
  async flag(target: ReportedTarget, reason: ModerationReason): Promise<void> {
    await this.moderation?.intake.flag(target, reason);
  }
}

/** Datos comunes de una denuncia hecha por alguien desde un pilar. */
export const reportFrom = (
  reporterId: string,
  target: ReportedTarget,
  reason: ModerationReason,
  sourceId: string,
  text: string | null,
): ReportInput => ({ ...target, reporterId, reason, sourceId, text });

/** El perfil de Citas de una cuenta, como contenido que se denuncia o se revisa. */
export const datingProfile = (accountId: string): ReportedTarget => ({
  origin: 'citas',
  target: 'perfil',
  targetId: accountId,
  accountId,
});

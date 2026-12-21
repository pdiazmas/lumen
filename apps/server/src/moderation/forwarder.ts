import type { ModerationReason } from '@lumen/contracts';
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

  /** Revisión automática de texto nuevo: solo abre caso, nunca retira nada. */
  async screen(target: ReportedTarget, text: string): Promise<void> {
    if (text.trim()) await this.moderation?.intake.screen(target, text);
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

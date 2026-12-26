import { LumenError, type DatingReport } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { LikeService } from './likes';
import type { ProfileService } from './profiles';
import { reports, type ReportEvidence } from './schema';
import { sealJson, unsealJson } from './sealing';

const purpose = (reportId: string) => `citas.report:${reportId}`;

/**
 * Denuncias de Citas (CIT-24): se guardan para que las revise una persona del equipo (TRV-22) y,
 * desde ese momento, quien denuncia y la persona denunciada dejan de verse en Citas.
 */
export class SafetyService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly likes: LikeService,
  ) {}

  /** Las denuncias que ha hecho una persona, para la copia de sus datos. */
  async mine(reporterId: string) {
    const rows = await this.ctx.db.select().from(reports).where(eq(reports.reporterId, reporterId));
    return rows.map((row) => ({
      targetId: row.targetId,
      reason: row.reason,
      createdAt: row.createdAt,
      ...unsealJson<ReportEvidence>(this.ctx.keys.field, purpose(row.id), row.evidence),
    }));
  }

  /** `filed` dice si ha quedado guardada: la respuesta a quien denuncia es la misma en los dos casos. */
  async report(reporterId: string, report: DatingReport): Promise<{ id: string; filed: boolean }> {
    const { targetId, reason, details, messages } = report;
    if (reporterId === targetId) throw new LumenError('VALIDATION_FAILED');
    await this.profiles.assertExists(reporterId);
    const id = uuidv7();
    // Sin perfil al otro lado no hay nada que denunciar, pero la respuesta es la misma: denunciar
    // no sirve para saber quién usa Citas (SEG-65).
    if (!(await this.profiles.row(targetId))) return { id, filed: false };
    await this.ctx.db.insert(reports).values({
      id,
      reporterId,
      targetId,
      reason,
      evidence: sealJson<ReportEvidence>(this.ctx.keys.field, purpose(id), { details, messages }),
      createdAt: this.ctx.clock.now(),
    });
    await this.likes.separate(reporterId, targetId);
    return { id, filed: true };
  }

  /** Detalle y mensajes de una denuncia, para la cola de moderación (TRV-22). */
  async evidence(reportId: string): Promise<ReportEvidence> {
    const [row] = await this.ctx.db.select().from(reports).where(eq(reports.id, reportId));
    if (!row) throw new LumenError('NOT_FOUND');
    return unsealJson<ReportEvidence>(this.ctx.keys.field, purpose(row.id), row.evidence);
  }

  /** Al borrar la cuenta se borran las denuncias que hizo; las recibidas siguen para moderación. */
  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(reports).where(eq(reports.reporterId, accountId));
  }
}

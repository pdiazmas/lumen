import { LumenError, type DatingReport } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { LikeService } from './likes';
import { reviewable, type ProfileService } from './profiles';
import { lockProfiles } from './relations';

/**
 * Denuncias de Citas (CIT-24): se guardan para que las revise una persona del equipo (TRV-22) y,
 * desde ese momento, quien denuncia y la persona denunciada dejan de verse en Citas.
 */
export class SafetyService {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly likes: LikeService,
    private readonly evidence: EvidenceService,
  ) {}

  /** `filed` dice si ha quedado guardada: la respuesta a quien denuncia es la misma en los dos casos. */
  async report(reporterId: string, report: DatingReport): Promise<{ id: string; filed: boolean }> {
    const { targetId } = report;
    if (reporterId === targetId) throw new LumenError('VALIDATION_FAILED');
    await this.profiles.assertExists(reporterId);
    const reported = await this.profiles.row(targetId);
    // Sin perfil al otro lado no hay nada que denunciar, pero la respuesta es la misma: denunciar
    // no sirve para saber quién usa Citas (SEG-65).
    if (!reported) return { id: uuidv7(), filed: false };
    const id = await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, reporterId, targetId);
      await this.likes.separate(tx, reporterId, targetId);
      return this.evidence.store(tx, reporterId, report, reviewable(reported));
    });
    return { id, filed: true };
  }
}

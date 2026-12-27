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

  /**
   * Denuncia un perfil o a la persona de un match, aunque ya no se vean o haya borrado su perfil.
   * `filed` lleva su cuenta si ha quedado guardada; con un id que no es de nadie la respuesta a quien
   * denuncia es la misma: denunciar no sirve para saber quién usa Citas (SEG-65).
   */
  async report(
    reporterId: string,
    report: DatingReport,
  ): Promise<{ id: string; filed: string | null }> {
    const targetId = await this.profiles.reportable(reporterId, report.targetId);
    if (!targetId) return { id: uuidv7(), filed: null };
    if (reporterId === targetId) throw new LumenError('VALIDATION_FAILED');
    const id = await this.ctx.db.transaction(async (tx) => {
      await lockProfiles(tx, reporterId, targetId);
      // Ya bloqueado: lo que se guarda como prueba es lo que hay, no lo que se estaba cambiando.
      const reported = await this.profiles.legible(targetId, tx);
      const stored = await this.evidence.store(
        tx,
        reporterId,
        { ...report, targetId },
        reported
          ? {
              profile: reviewable(reported),
              declared: {
                name: (await this.ctx.identity.anyProfiles([targetId]))[0]?.displayName ?? null,
                birthDate: reported.birthDate,
                gender: reported.gender,
              },
            }
          : {},
      );
      await this.likes.separate(tx, reporterId, targetId);
      return stored;
    });
    return { id, filed: targetId };
  }
}

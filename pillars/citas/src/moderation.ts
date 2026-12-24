import type { CaseEvidence, ModerationEnforcer, ModerationTarget } from '@lumen/contracts';
import type { EvidenceService } from './evidence';
import { reviewable, type ProfileService } from './profiles';

/**
 * Lo que Citas hace con las decisiones de moderación (TRV-07): retirar el perfil de Descubrir y
 * enseñar al equipo las pruebas de las denuncias, que solo se descifran aquí (SEC-15).
 */
export class CitasModeration implements ModerationEnforcer {
  constructor(
    private readonly profiles: ProfileService,
    private readonly stored: EvidenceService,
  ) {}

  async remove(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.profiles.setRemoved(accountId, true);
  }

  async restore(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.profiles.setRemoved(accountId, false);
  }

  /** Lo denunciado, cómo era el perfil al denunciarlo y cómo es ahora, si ha cambiado. */
  async evidence(
    _target: ModerationTarget,
    accountId: string,
    sourceIds: string[],
  ): Promise<CaseEvidence> {
    const reports = await this.stored.ofCase(accountId, sourceIds);
    const row = await this.profiles.row(accountId);
    const versions = [...reports.map((r) => r.profile), row ? reviewable(row) : undefined];
    const texts = new Set([...reports.map((r) => r.details), ...versions.map((v) => v?.text)]);
    texts.delete(null);
    texts.delete(undefined);
    texts.delete('');
    return {
      text: texts.size ? [...texts].join('\n\n') : null,
      mediaIds: [...new Set(versions.flatMap((v) => v?.mediaIds ?? []))],
      messages: reports.flatMap((r) => r.messages),
    };
  }
}

import {
  ageOn,
  type CaseEvidence,
  type ModerationEnforcer,
  type ModerationTarget,
  type OpenedMedia,
} from '@lumen/contracts';
import type { CitasContext } from './context';
import type { EvidenceService } from './evidence';
import type { CitasMediaService } from './media';
import { reviewable, type ProfileService } from './profiles';

/**
 * Lo que Citas hace con las decisiones de moderación (TRV-07): retirar el perfil de Descubrir y
 * enseñar al equipo las pruebas de las denuncias, que solo se descifran aquí (SEC-15).
 */
export class CitasModeration implements ModerationEnforcer {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profiles: ProfileService,
    private readonly stored: EvidenceService,
    private readonly media: CitasMediaService,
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
    const texts = new Set(versions.flatMap((v) => v?.text || []));
    const [account] = await this.ctx.identity.anyProfiles([accountId]);
    // En «menor» o «perfil falso», lo que hay que juzgar es justo esto.
    const declared = row && [
      account?.displayName,
      `${ageOn(row.birthDate, this.ctx.clock.now())} años`,
      row.gender,
    ];
    return {
      ...(declared && { about: declared.filter(Boolean).join(', ') }),
      text: [...texts].join('\n\n') || null,
      mediaIds: [...new Set(versions.flatMap((v) => v?.mediaIds ?? []))],
      messages: reports.flatMap((r) => [...(r.comment ? [r.comment] : []), ...r.messages]),
      told: reports.flatMap((r) => (r.details ? [r.details] : [])),
    };
  }

  openEvidence(mediaId: string): Promise<OpenedMedia> {
    return this.media.open(mediaId, async () => true);
  }
}

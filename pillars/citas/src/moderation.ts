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
import type { RemovalService } from './removals';
import type { ReportEvidence } from './schema';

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
    private readonly removals: RemovalService,
  ) {}

  async remove(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.removals.set(accountId, true);
  }

  async restore(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.removals.set(accountId, false);
  }

  /** Lo denunciado, cómo era el perfil al denunciarlo y cómo es ahora, si ha cambiado. */
  async evidence(
    _target: ModerationTarget,
    accountId: string,
    sourceIds: string[],
  ): Promise<CaseEvidence> {
    const reports = await this.stored.ofCase(accountId, sourceIds);
    const row = await this.profiles.legible(accountId);
    const versions = [...reports.map((r) => r.profile), row ? reviewable(row) : undefined];
    const texts = new Set(versions.flatMap((v) => v?.text || []));
    const [account] = await this.ctx.identity.anyProfiles([accountId]);
    // En «menor» o «perfil falso», lo que hay que juzgar es justo esto.
    const told = new Set(reports.flatMap((r) => (r.declared ? this.who(r.declared) : [])));
    const now = row && this.who({ name: account?.displayName ?? null, ...row });
    const before = [...told].filter((who) => who !== now).join('; ');
    const about = before && now ? `Al denunciarlo: ${before}. Ahora: ${now}` : (now ?? before);
    return {
      ...(about && { about }),
      text: [...texts].join('\n\n') || null,
      mediaIds: [...new Set(versions.flatMap((v) => v?.mediaIds ?? []))],
      messages: reports.flatMap((r) => r.messages),
      recorded: reports.flatMap((r) => r.comment ?? []),
      told: reports.flatMap((r) => (r.details ? [r.details] : [])),
    };
  }

  private who({ name, birthDate, gender }: NonNullable<ReportEvidence['declared']>): string {
    const age = `${ageOn(birthDate, this.ctx.clock.now())} años`;
    return [name, age, gender].filter(Boolean).join(', ');
  }

  openEvidence(mediaId: string): Promise<OpenedMedia> {
    return this.media.open(mediaId, async () => true);
  }
}

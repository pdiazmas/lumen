import type { CaseEvidence, ModerationEnforcer, ModerationTarget } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { CitasContext } from './context';
import type { ProfileService } from './profiles';
import type { SafetyService } from './safety';
import { profiles } from './schema';

/**
 * Lo que Citas hace con las decisiones de moderación (TRV-07): retirar el perfil de Descubrir y
 * enseñar al equipo las pruebas de las denuncias, que solo se descifran aquí (SEC-15).
 */
export class CitasModeration implements ModerationEnforcer {
  constructor(
    private readonly ctx: CitasContext,
    private readonly profileService: ProfileService,
    private readonly safety: SafetyService,
  ) {}

  async remove(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.mark(accountId, this.ctx.clock.now());
  }

  async restore(target: ModerationTarget, accountId: string): Promise<void> {
    if (target === 'perfil') await this.mark(accountId, null);
  }

  async evidence(
    _target: ModerationTarget,
    accountId: string,
    sourceIds: string[],
  ): Promise<CaseEvidence> {
    const reports = await Promise.all(sourceIds.map((id) => this.safety.evidence(id)));
    const details = reports.flatMap((r) => (r.details ? [r.details] : []));
    const row = await this.profileService.row(accountId);
    return {
      text: details.length ? details.join('\n\n') : null,
      mediaIds: row?.photoIds ?? [],
      messages: reports.flatMap((r) => r.messages),
    };
  }

  private async mark(accountId: string, removedAt: Date | null) {
    await this.ctx.db.update(profiles).set({ removedAt }).where(eq(profiles.accountId, accountId));
  }
}

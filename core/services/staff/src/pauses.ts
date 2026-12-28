import { LumenError, type Pillar, type PillarStatus } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { AuditService } from './audit';
import type { StaffContext } from './context';
import { members, pauses } from './schema';
import type { StaffPrincipal } from './sessions';

/**
 * Pausas de pilares ante una incidencia (TRV-18). Se guardan: un servidor que se reinicia no vuelve
 * a encender lo que alguien paró.
 */
export class PauseService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  async current(): Promise<Map<Pillar, NonNullable<PillarStatus['paused']>>> {
    const rows = await this.ctx.db
      .select()
      .from(pauses)
      .innerJoin(members, eq(members.id, pauses.memberId));
    return new Map(
      rows.map(({ pauses: pause, members: member }) => [
        pause.pillar,
        { by: member.name, reason: pause.reason, since: pause.createdAt.toISOString() },
      ]),
    );
  }

  async pause(who: StaffPrincipal, pillar: Pillar, reason: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const added = await tx
        .insert(pauses)
        .values({ pillar, memberId: who.member.id, reason, createdAt: this.ctx.clock.now() })
        .onConflictDoNothing()
        .returning();
      if (!added.length) throw new LumenError('CONFLICT');
      const action = `Pilar en pausa: ${pillar}. ${reason}`;
      await this.audit.record({ memberId: who.member.id, action }, tx);
    });
  }

  async resume(who: StaffPrincipal, pillar: Pillar): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const removed = await tx.delete(pauses).where(eq(pauses.pillar, pillar)).returning();
      if (!removed.length) throw new LumenError('CONFLICT');
      const action = `Fin de la pausa: ${pillar}`;
      await this.audit.record({ memberId: who.member.id, action }, tx);
    });
  }
}

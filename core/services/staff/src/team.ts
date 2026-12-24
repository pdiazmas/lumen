import { LumenError, type StaffTeamMember } from '@lumen/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import type { AuditService } from './audit';
import type { StaffContext } from './context';
import { members, sessions } from './schema';

/** Quién forma el personal y cómo se le da de baja (SEG-52). */
export class TeamService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<StaffTeamMember[]> {
    const rows = await this.ctx.db.select().from(members).orderBy(members.createdAt);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role,
      active: row.active,
      since: row.createdAt.toISOString(),
    }));
  }

  /**
   * Baja de un miembro: deja de poder entrar y se le cierran las sesiones abiertas. Nadie se da de
   * baja a sí mismo, para que el personal no se quede sin nadie de seguridad por error.
   */
  async disable(byMemberId: string, memberId: string): Promise<void> {
    if (byMemberId === memberId) throw new LumenError('FORBIDDEN');
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      const disabled = await tx
        .update(members)
        .set({ active: false })
        .where(and(eq(members.id, memberId), eq(members.active, true)))
        .returning({ id: members.id });
      if (!disabled.length) throw new LumenError('NOT_FOUND');
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.memberId, memberId), isNull(sessions.revokedAt)));
    });
    await this.audit.record({ memberId: byMemberId, action: 'Baja de un miembro del personal' });
  }
}

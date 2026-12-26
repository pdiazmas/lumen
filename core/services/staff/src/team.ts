import { LumenError, type StaffMember, type StaffTeamMember } from '@lumen/contracts';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { toMember, type AuditService } from './audit';
import { assertSeasoned, type StaffContext } from './context';
import { invites, members, securityKeys, sessions } from './schema';

/** Quién forma el personal y cómo se le da de baja (SEG-52). */
export class TeamService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  /** Los miembros con estos identificadores, también los que ya no entran. */
  async named(ids: string[]): Promise<StaffMember[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db.select().from(members).where(inArray(members.id, ids));
    return rows.map(toMember);
  }

  async list(): Promise<StaffTeamMember[]> {
    const rows = await this.ctx.db.select().from(members).orderBy(members.createdAt);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role,
      active: row.active,
      since: row.createdAt.toISOString(),
      ownAccount: row.ownAccount !== null,
    }));
  }

  /** Apunta cuál es la cuenta de LUMEN de alguien del personal, o que no tiene (PER-14). */
  async setOwnAccount(
    byMemberId: string,
    memberId: string,
    accountId: string | null,
  ): Promise<void> {
    // Con doble control, tampoco se quita la marca quien la lleva.
    if (this.ctx.dualControl && byMemberId === memberId) throw new LumenError('FORBIDDEN');
    await this.ctx.db.transaction(async (tx) => {
      const [member] = await tx
        .update(members)
        .set({ ownAccount: accountId && this.audit.subject(accountId) })
        .where(and(eq(members.id, memberId), eq(members.active, true)))
        .returning();
      if (!member) throw new LumenError('NOT_FOUND');
      await this.audit.record(
        {
          memberId: byMemberId,
          action: `Cuenta propia de ${member.name}: ${accountId ? 'apuntada' : 'ninguna'}`,
          accountId,
        },
        tx,
      );
    });
  }

  /** Para saber si una cuenta es la suya: nadie decide sobre sí mismo. */
  async ownership(memberId: string): Promise<(accountId: string) => boolean> {
    const [member] = await this.ctx.db
      .select({ own: members.ownAccount })
      .from(members)
      .where(eq(members.id, memberId));
    const own = member?.own;
    return (accountId) => !!own && this.audit.subject(accountId) === own;
  }

  /**
   * Baja de un miembro: deja de poder entrar, se le cierran las sesiones y se anulan las
   * invitaciones que creó. Nadie se da de baja a sí mismo y, para que dos personas no se den de baja
   * a la vez y el panel se quede sin nadie de seguridad, las bajas van de una en una.
   */
  async disable(byMemberId: string, memberId: string): Promise<void> {
    if (byMemberId === memberId) throw new LumenError('FORBIDDEN');
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lumen.staff.team'))`);
      const [actor] = await tx.select().from(members).where(eq(members.id, byMemberId));
      if (!actor?.active) throw new LumenError('FORBIDDEN');
      const disabled = await tx
        .update(members)
        .set({ active: false })
        .where(and(eq(members.id, memberId), eq(members.active, true)))
        .returning();
      const [gone] = disabled;
      if (!gone) throw new LumenError('NOT_FOUND');
      await tx.delete(securityKeys).where(eq(securityKeys.memberId, memberId));
      if (gone.role === 'seguridad') assertSeasoned(this.ctx, actor);
      await tx
        .update(invites)
        .set({ expiresAt: now })
        .where(
          and(eq(invites.createdBy, memberId), isNull(invites.usedAt), gt(invites.expiresAt, now)),
        );
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.memberId, memberId), isNull(sessions.revokedAt)));
      await this.audit.record(
        { memberId: byMemberId, action: `Baja del personal: ${gone.name}` },
        tx,
      );
    });
  }
}

import {
  LumenError,
  ROLE_PERMISSIONS,
  STAFF_IDLE_MINUTES,
  type StaffMember,
  type StaffPermission,
  type StaffSession,
} from '@lumen/contracts';
import { keyedDigest, randomToken } from '@lumen/crypto';
import { and, eq, gt, gte, isNull, lt, ne } from 'drizzle-orm';
import { toMember, type AuditService } from './audit';
import { addMinutes, type StaffContext } from './context';
import { challenges, grants, invites, members, proposals, sessions } from './schema';

const SESSION_MINUTES = 8 * 60;
/** Días que se guardan las sesiones e invitaciones caducadas, como las de las cuentas. */
const KEEP_DAYS = 90;
/** Usar el panel alarga la sesión; se apunta como mucho una vez por minuto. */
const SEEN_EVERY_MINUTES = 1;

export interface StaffPrincipal {
  member: StaffMember;
  permissions: readonly StaffPermission[];
  expiresAt: Date;
}

/** Sesiones del panel: tokens opacos, solo su huella en la base de datos. */
export class StaffSessionService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  async open(memberId: string): Promise<{ token: string; session: StaffSession }> {
    const token = randomToken(32);
    const now = this.ctx.clock.now();
    const expiresAt = addMinutes(now, SESSION_MINUTES);
    await this.ctx.db.insert(sessions).values({
      digest: this.digest(token),
      memberId,
      createdAt: now,
      expiresAt,
      lastSeenAt: now,
    });
    const [member] = await this.ctx.db.select().from(members).where(eq(members.id, memberId));
    await this.audit.record({ memberId, action: 'Entrada al panel' });
    return { token, session: { member: toMember(member!), expiresAt: expiresAt.toISOString() } };
  }

  /** Cierra las de todo el equipo, o las abiertas desde `since`, y lo apunta. Devuelve cuántas. */
  async closeAll(since?: Date): Promise<number> {
    return this.ctx.db.transaction(async (tx) => {
      const closed = await tx
        .update(sessions)
        .set({ revokedAt: this.ctx.clock.now() })
        .where(and(isNull(sessions.revokedAt), since && gte(sessions.createdAt, since)))
        .returning({ digest: sessions.digest });
      await this.audit.record({ memberId: null, action: 'Cierre de todas las sesiones' }, tx);
      return closed.length;
    });
  }

  /** Sesión vigente, sin cerrar, usada en los últimos 30 minutos y de un miembro activo. */
  async authenticate(token: string): Promise<StaffPrincipal | null> {
    const now = this.ctx.clock.now();
    const digest = this.digest(token);
    const [found] = await this.ctx.db
      .select({ session: sessions, member: members })
      .from(sessions)
      .innerJoin(members, eq(members.id, sessions.memberId))
      .where(
        and(
          eq(sessions.digest, digest),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
          gt(sessions.lastSeenAt, addMinutes(now, -STAFF_IDLE_MINUTES)),
          eq(members.active, true),
        ),
      );
    if (!found) return null;
    if (found.session.lastSeenAt < addMinutes(now, -SEEN_EVERY_MINUTES)) {
      await this.ctx.db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(eq(sessions.digest, digest));
    }
    return {
      member: toMember(found.member),
      permissions: ROLE_PERMISSIONS[found.member.role],
      expiresAt: found.session.expiresAt,
    };
  }

  async close(token: string): Promise<void> {
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(eq(sessions.digest, this.digest(token)));
  }

  /** Borra retos, invitaciones, sesiones y accesos que ya no sirven; quién entró queda en el registro. */
  async purgeExpired(): Promise<void> {
    const now = this.ctx.clock.now();
    const before = addMinutes(now, -KEEP_DAYS * 24 * 60);
    await this.ctx.db.delete(challenges).where(lt(challenges.expiresAt, now));
    await this.ctx.db.delete(invites).where(lt(invites.expiresAt, before));
    await this.ctx.db.delete(sessions).where(lt(sessions.expiresAt, before));
    await this.ctx.db.delete(grants).where(lt(grants.createdAt, before));
    await this.ctx.db
      .delete(proposals)
      .where(and(ne(proposals.status, 'pendiente'), lt(proposals.createdAt, before)));
  }

  private digest(token: string) {
    return keyedDigest(token, this.ctx.keys.tokens);
  }
}

/** Corta la petición si la función del miembro no incluye el permiso. */
export function assertPermission(principal: StaffPrincipal, permission: StaffPermission): void {
  if (!principal.permissions.includes(permission)) throw new LumenError('FORBIDDEN');
}

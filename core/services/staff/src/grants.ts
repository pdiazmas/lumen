import {
  LumenError,
  type AccessGrant,
  type AccessRequest,
  type AccessScope,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { aliasedTable, and, desc, eq, gt, inArray } from 'drizzle-orm';
import { toMember, type AuditService } from './audit';
import { addMinutes, assertSeasoned, type StaffContext } from './context';
import { grants, members } from './schema';
import type { StaffPrincipal } from './sessions';

/** Minutos de cada acceso: el de un caso propio se concede solo; el de contacto lo aprueba seguridad. */
const MINUTES: Record<AccessScope, number> = { caso: 15, contacto: 30 };
/** Una petición sin contestar caduca al día siguiente. */
const PENDING_MINUTES = 24 * 60;
const approvers = aliasedTable(members, 'approvers');

interface GrantRow {
  grant: typeof grants.$inferSelect;
  member: typeof members.$inferSelect;
  approver: typeof members.$inferSelect | null;
}

/**
 * Accesos temporales a los datos de una persona (SEC-21): siempre con caso y justificación, con
 * caducidad, y cada uno queda en el registro. El de contacto necesita que otra persona lo apruebe.
 */
export class GrantService {
  constructor(
    private readonly ctx: StaffContext,
    private readonly audit: AuditService,
  ) {}

  /**
   * `caseOpen`: el servidor ya comprobó que hay un caso abierto sobre esa cuenta que esta persona
   * puede trabajar. Sin él no se concede ni se pide nada, y el intento queda anotado.
   */
  async request(
    who: StaffPrincipal,
    request: AccessRequest,
    caseOpen: boolean,
  ): Promise<AccessGrant> {
    if (!caseOpen) {
      await this.audit.record({
        memberId: who.member.id,
        action: 'Acceso denegado: sin caso abierto',
        accountId: request.accountId,
        caseRef: request.caseRef,
      });
      throw new LumenError('FORBIDDEN');
    }
    const now = this.ctx.clock.now();
    const automatic = request.scope === 'caso';
    const id = uuidv7();
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(grants).values({
        id,
        memberId: who.member.id,
        ...request,
        status: automatic ? 'activo' : 'pendiente',
        expiresAt: automatic ? addMinutes(now, MINUTES.caso) : null,
        createdAt: now,
      });
      await this.audit.record(
        {
          memberId: who.member.id,
          action: automatic ? 'Acceso a un caso' : 'Petición de acceso a contacto',
          accountId: request.accountId,
          caseRef: request.caseRef,
          approvedBy: automatic ? 'Automático' : null,
        },
        tx,
      );
    });
    return this.get(id);
  }

  /** Aprueba otra persona con permiso de accesos; nunca quien lo pidió. */
  async decide(approver: StaffPrincipal, grantId: string, approve: boolean): Promise<AccessGrant> {
    const grant = await this.get(grantId);
    if (grant.staff.id === approver.member.id) throw new LumenError('FORBIDDEN');
    const now = this.ctx.clock.now();
    if (approve) await this.assertIndependent(approver.member.id, grant.staff.id);
    await this.ctx.db.transaction(async (tx) => {
      const decided = await tx
        .update(grants)
        .set(
          approve
            ? {
                status: 'activo',
                approvedBy: approver.member.id,
                expiresAt: addMinutes(now, MINUTES[grant.scope]),
              }
            : { status: 'rechazado', approvedBy: approver.member.id },
        )
        .where(and(eq(grants.id, grantId), this.waiting()))
        .returning({ id: grants.id });
      if (decided.length === 0) throw new LumenError('CONFLICT');
      await this.audit.record(
        {
          memberId: approver.member.id,
          action: approve ? 'Acceso aprobado' : 'Acceso rechazado',
          accountId: grant.accountId,
          caseRef: grant.caseRef,
          approvedBy: approver.member.name,
        },
        tx,
      );
    });
    return this.get(grantId);
  }

  /**
   * Quien aprueba no puede haber invitado a quien pide, ni al revés, ni ser un alta reciente
   * (SEG-52): así nadie se da de alta una segunda identidad para aprobarse a sí mismo.
   */
  private async assertIndependent(approverId: string, requesterId: string) {
    if (!this.ctx.dualControl) return;
    const rows = await this.ctx.db
      .select()
      .from(members)
      .where(inArray(members.id, [approverId, requesterId]));
    const approver = rows.find((row) => row.id === approverId);
    const requester = rows.find((row) => row.id === requesterId);
    if (!approver || !requester) throw new LumenError('FORBIDDEN');
    if (approver.invitedBy === requester.id || requester.invitedBy === approver.id)
      throw new LumenError('FORBIDDEN', 'Tiene que hacerlo otra persona de seguridad');
    assertSeasoned(this.ctx, approver);
  }

  /** Peticiones que aún se pueden decidir: ni caducadas ni de alguien que ya no está. */
  private waiting() {
    return and(
      eq(grants.status, 'pendiente'),
      gt(grants.createdAt, addMinutes(this.ctx.clock.now(), -PENDING_MINUTES)),
      inArray(
        grants.memberId,
        this.ctx.db.select({ id: members.id }).from(members).where(eq(members.active, true)),
      ),
    );
  }

  /** Al borrar la cuenta se van sus accesos con sus motivos; el registro la guarda seudonimizada. */
  async purgeAccount(accountId: string): Promise<void> {
    await this.ctx.db.delete(grants).where(eq(grants.accountId, accountId));
  }

  /** El acceso vigente de este miembro a esta cuenta; con `caseRef`, solo el de ese caso. */
  async active(
    memberId: string,
    accountId: string,
    scope: AccessScope,
    caseRef?: string,
  ): Promise<AccessGrant | null> {
    const [row] = await this.query()
      .where(
        and(
          eq(grants.memberId, memberId),
          eq(grants.accountId, accountId),
          eq(grants.scope, scope),
          caseRef ? eq(grants.caseRef, caseRef) : undefined,
          eq(grants.status, 'activo'),
          gt(grants.expiresAt, this.ctx.clock.now()),
        ),
      )
      .orderBy(desc(grants.expiresAt))
      .limit(1);
    return row ? this.toGrant(row) : null;
  }

  async require(memberId: string, accountId: string, scope: AccessScope): Promise<AccessGrant> {
    const grant = await this.active(memberId, accountId, scope);
    if (!grant) throw new LumenError('FORBIDDEN');
    return grant;
  }

  /** Peticiones pendientes de aprobar y accesos propios recientes. */
  async list(memberId: string): Promise<{ pending: AccessGrant[]; mine: AccessGrant[] }> {
    const pending = await this.query().where(this.waiting()).orderBy(grants.createdAt);
    const mine = await this.query()
      .where(eq(grants.memberId, memberId))
      .orderBy(desc(grants.createdAt))
      .limit(20);
    return { pending: pending.map((r) => this.toGrant(r)), mine: mine.map((r) => this.toGrant(r)) };
  }

  private async get(id: string): Promise<AccessGrant> {
    const [row] = await this.query().where(eq(grants.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.toGrant(row);
  }

  private query() {
    return this.ctx.db
      .select({ grant: grants, member: members, approver: approvers })
      .from(grants)
      .innerJoin(members, eq(members.id, grants.memberId))
      .leftJoin(approvers, eq(approvers.id, grants.approvedBy))
      .$dynamic();
  }

  private toGrant({ grant, member, approver }: GrantRow): AccessGrant {
    const expired = grant.status === 'activo' && grant.expiresAt! <= this.ctx.clock.now();
    return {
      id: grant.id,
      staff: toMember(member),
      accountId: grant.accountId,
      scope: grant.scope,
      caseRef: grant.caseRef,
      justification: grant.justification,
      status: expired ? 'caducado' : grant.status,
      approvedBy: approver ? toMember(approver) : null,
      expiresAt: grant.expiresAt?.toISOString() ?? null,
      createdAt: grant.createdAt.toISOString(),
    };
  }
}

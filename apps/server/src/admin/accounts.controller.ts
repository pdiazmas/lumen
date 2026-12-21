import {
  AccessRequestSchema,
  ROLE_PERMISSIONS,
  type AccessGrantList,
  AccountSearchSchema,
  KycDecisionSchema,
  type AccessGrant,
  type AccessRequest,
  type AccountDetail,
  type AccountEvent,
  type KycDecision,
  type KycReview,
  type StaffAccount,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { IdParam } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { MODERATION, STAFF } from '../moderation/tokens';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff, RequiresStaff } from './staff.guard';

/** Número de una verificación en revisión: K- y el final de su sesión (d-adm-kyc). */
const kycRef = (sessionId: string) => `K-${sessionId.slice(-6)}`;

/**
 * Personas (d-adm-usuarios, d-adm-usuario), accesos temporales y verificación de identidad
 * (d-adm-kyc). La lista no enseña teléfono, correo ni mensajes; la ficha pide acceso.
 */
@AdminRoutes('people', 'users')
export class AdminAccountsController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(STAFF) private readonly staff: Staff,
    private readonly access: AdminAccess,
  ) {}

  @Get('accounts')
  async search(
    @CurrentStaff() me: StaffPrincipal,
    @ZodQuery(AccountSearchSchema) q: z.infer<typeof AccountSearchSchema>,
  ): Promise<StaffAccount[]> {
    const found = await this.identity.staff.search(q.q, q.filter);
    const counts = await this.moderation.cases.reportCounts(found.map((a) => a.id));
    await this.access.record(me, 'Búsqueda de usuarios', null);
    return found.map((a) => ({ ...a, reports: counts.get(a.id) ?? 0 }));
  }

  /** La ficha exige un acceso vigente; el contacto, uno de contacto aprobado por seguridad. */
  @Get('accounts/:id')
  async detail(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<AccountDetail> {
    const grant = await this.staff.grants.require(me.member.id, id, 'caso');
    const contactGrant = await this.staff.grants.active(me.member.id, id, 'contacto');
    const [view, history, verifications, counts] = await Promise.all([
      this.identity.staff.account(id),
      this.moderation.cases.byAccount(id),
      this.identity.staff.verificationHistory(id),
      this.moderation.cases.reportCounts([id]),
    ]);
    const origin = new Map(history.cases.map((c) => [c.id, c.origin]));
    const events: AccountEvent[] = [
      ...history.cases.map((c) => ({
        at: c.openedAt,
        kind: 'denuncia' as const,
        origin: c.origin,
        detail: `${c.ref} · ${c.reason}`,
      })),
      ...history.decisions.map((d) => ({
        at: d.decidedAt.toISOString(),
        kind: 'decision' as const,
        origin: origin.get(d.caseId) ?? 'nucleo',
        detail: d.action,
      })),
      ...verifications.map((v) => ({
        at: v.at.toISOString(),
        kind: 'verificacion' as const,
        origin: 'nucleo' as const,
        detail: v.status,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    await this.access.record(me, 'Ficha de usuario', grant);
    if (contactGrant) await this.access.record(me, 'Contacto de usuario', contactGrant);
    return {
      account: { ...view, reports: counts.get(id) ?? 0 },
      events,
      openCaseId: history.cases.find((c) => c.status === 'abierto')?.id ?? null,
      contact: contactGrant ? await this.identity.staff.contact(id) : null,
    };
  }

  /** Pedir acceso: el de caso necesita un caso abierto o una verificación en revisión. */
  @Post('access')
  async request(
    @CurrentStaff() me: StaffPrincipal,
    @ZodBody(AccessRequestSchema) body: AccessRequest,
  ): Promise<AccessGrant> {
    const refs = await this.moderation.cases.openRefs(body.accountId);
    const kyc = (await this.identity.staff.kycQueue())
      .filter((r) => r.accountId === body.accountId)
      .map((r) => kycRef(r.sessionId));
    return this.staff.grants.request(me, body, [...refs, ...kyc].includes(body.caseRef));
  }

  /** Los accesos propios y, solo para seguridad, los que esperan aprobación. */
  @Get('access')
  @RequiresStaff(null)
  async grants(@CurrentStaff() me: StaffPrincipal): Promise<AccessGrantList> {
    const { pending, mine } = await this.staff.grants.list(me.member.id);
    return { pending: ROLE_PERMISSIONS[me.member.role].includes('access') ? pending : [], mine };
  }

  @Post('access/:id')
  @RequiresStaff('access')
  decide(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(z.object({ approve: z.boolean() }).strict()) body: { approve: boolean },
  ): Promise<AccessGrant> {
    return this.staff.grants.decide(me, id, body.approve);
  }

  @Get('kyc')
  @RequiresStaff('kyc')
  async kyc(@CurrentStaff() me: StaffPrincipal): Promise<KycReview[]> {
    const queue = await this.identity.staff.kycQueue();
    await this.access.record(me, 'Cola de verificación', null);
    return queue;
  }

  @Post('kyc/:sessionId')
  @HttpCode(204)
  @RequiresStaff('kyc')
  async decideKyc(
    @CurrentStaff() me: StaffPrincipal,
    @Param('sessionId', new ZodPipe(z.string().min(8).max(100))) sessionId: string,
    @ZodBody(KycDecisionSchema) body: KycDecision,
  ): Promise<void> {
    const accountId = await this.identity.staff.decideKyc(sessionId, body);
    await this.staff.audit.record({
      memberId: me.member.id,
      action: `Verificación: ${body.outcome}`,
      accountId,
      caseRef: kycRef(sessionId),
      approvedBy: 'Automático',
    });
  }
}

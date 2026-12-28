import {
  AccessRequestSchema,
  type AccessGrantList,
  AccountSearchSchema,
  KycDecisionSchema,
  LumenError,
  ProposalAnswerSchema,
  kycClear,
  kycRef,
  type AccessGrant,
  type AccessRequest,
  type AccountDetail,
  type AccountEvent,
  type KycDecision,
  type KycReview,
  type ProposalAnswer,
  type StaffAccount,
  type StaffKycReview,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import type { Support } from '@lumen/support';
import { Get, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { IdParam } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { MODERATION, STAFF, SUPPORT } from '../moderation/tokens';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { AdminAccess, decidersOf } from './access';
import { AdminRoutes, CurrentStaff, RequiresStaff } from './staff.guard';

/** Cómo se llama cada resultado en el registro de accesos, que lo lee una persona. */
const KYC_ACTION: Record<KycDecision['outcome'], string> = {
  aprobar: 'aprobada',
  'nuevas-fotos': 'nuevas fotos pedidas',
  rechazar: 'rechazada',
};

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
    @Optional() @Inject(SUPPORT) private readonly support?: Support,
  ) {}

  @Get('accounts')
  async search(
    @CurrentStaff() me: StaffPrincipal,
    @ZodQuery(AccountSearchSchema) q: z.infer<typeof AccountSearchSchema>,
  ): Promise<StaffAccount[]> {
    const found = await this.identity.staff.search(q.q, q.filter);
    const ids = found.map((a) => a.id);
    const standing = await this.standing(me, ids);
    await this.access.record(me, 'Búsqueda de usuarios', null, ids);
    return found.map((a) => ({ ...a, ...standing(a.id) }));
  }

  /**
   * Lo que se dice de unas cuentas a quien las mira: si tienen una medida en vigor y, solo a
   * moderación, cuánta gente las ha denunciado.
   */
  private async standing({ permissions }: StaffPrincipal, ids: string[]) {
    const [measured, counts] = await Promise.all([
      this.moderation.cases.measured(ids),
      permissions.includes('moderation') ? this.moderation.cases.reportCounts(ids) : null,
    ]);
    return (id: string) => ({
      measured: measured.has(id),
      reports: counts && (counts.get(id) ?? 0),
    });
  }

  /**
   * La ficha exige un acceso vigente; el contacto, uno de contacto aprobado por seguridad. De qué se
   * la denunció y qué se decidió, también en Citas, lo lee solo moderación.
   */
  @Get('accounts/:id')
  async detail(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<AccountDetail> {
    await this.access.assertNotOwn(me, [id]);
    const grant = await this.staff.grants.require(me.member.id, id, 'caso');
    const contactGrant = await this.staff.grants.active(me.member.id, id, 'contacto');
    const [view, history, verifications, standing, fundsHeld] = await Promise.all([
      this.identity.staff.account(id),
      me.permissions.includes('moderation')
        ? this.moderation.cases.byAccount(id)
        : { cases: [], decisions: [] },
      this.identity.staff.verificationHistory(id),
      this.standing(me, [id]),
      this.identity.staff.fundsHeld(id),
    ]);
    const team = await this.staff.team.named(history.decisions.flatMap(decidersOf));
    const names = new Map(team.map((member) => [member.id, member.name]));
    const cases = new Map(history.cases.map((c) => [c.id, c]));
    const events: AccountEvent[] = [
      ...history.cases.map((c) => ({
        at: c.openedAt,
        kind: 'denuncia' as const,
        origin: c.origin,
        caseRef: c.ref,
        detail: c.reason,
        by: [],
      })),
      ...history.decisions.map((d) => ({
        at: d.decidedAt.toISOString(),
        kind: 'decision' as const,
        origin: cases.get(d.caseId)?.origin ?? 'nucleo',
        caseRef: cases.get(d.caseId)?.ref ?? null,
        detail: d.action,
        by: decidersOf(d).flatMap((who) => names.get(who) ?? []),
      })),
      ...verifications.map((v) => ({
        at: v.at.toISOString(),
        kind: 'verificacion' as const,
        origin: 'nucleo' as const,
        caseRef: null,
        detail: v.status,
        by: [],
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    await this.access.record(me, 'Ficha de usuario', grant);
    if (contactGrant) await this.access.record(me, 'Contacto de usuario', contactGrant);
    return {
      account: { ...view, ...standing(id) },
      events,
      openCases: history.cases.filter((c) => c.status === 'abierto'),
      contact: contactGrant ? await this.identity.staff.contact(id) : null,
      fundsHeld,
    };
  }

  /**
   * Cuenta robada: fuera de todos los dispositivos, sin restringirla. Pide el mismo acceso que la
   * ficha, y el caso que lo justifica queda en el registro.
   */
  @Post('accounts/:id/sessions/close')
  @HttpCode(204)
  @RequiresStaff('support')
  async closeSessions(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<void> {
    await this.withCase(me, id, 'Sesiones cerradas');
    await this.identity.staff.closeSessions(id);
  }

  /** Alguien ha pedido recuperar la cuenta y su dueño no puede pararlo desde la app. */
  @Post('accounts/:id/recovery/stop')
  @HttpCode(204)
  @RequiresStaff('support')
  async stopRecovery(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    await this.withCase(me, id, 'Recuperación parada');
    await this.identity.staff.stopRecovery(id);
  }

  /** Cerrada por estafa: soporte ha comprobado que el dinero es suyo y puede sacarlo a otro banco. */
  @Post('accounts/:id/funds/release')
  @HttpCode(204)
  @RequiresStaff('support')
  async releaseFunds(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    await this.withCase(me, id, 'Retirada del saldo aprobada');
    await this.identity.staff.releaseFunds(id);
  }

  /** El proveedor dijo que era menor y se equivocó: puede volver a verificarse. */
  @Post('accounts/:id/verification/reset')
  @HttpCode(204)
  @RequiresStaff('support')
  async resetVerification(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<void> {
    await this.withCase(me, id, 'Verificación por repetir');
    const { verification } = await this.identity.staff.account(id);
    if (verification !== 'underage') throw new LumenError('CONFLICT');
    // Primero la moderación: si algo falla, se puede repetir entero.
    await this.moderation.decisions.minorCorrected(id);
    await this.identity.staff.clearUnderage(id);
  }

  /** Actuar sobre una cuenta pide el mismo acceso que su ficha, y el caso queda en el registro. */
  private async withCase(me: StaffPrincipal, id: string, action: string): Promise<void> {
    await this.access.assertNotOwn(me, [id]);
    await this.access.record(me, action, await this.staff.grants.require(me.member.id, id, 'caso'));
  }

  /** Pedir acceso: el de caso necesita un caso abierto o una verificación en revisión. */
  @Post('access')
  async request(
    @CurrentStaff() me: StaffPrincipal,
    @ZodBody(AccessRequestSchema) body: AccessRequest,
  ): Promise<AccessGrant> {
    await this.access.assertNotOwn(me, [body.accountId], body.caseRef);
    const refs = await this.openRefs(me, body.accountId);
    return this.staff.grants.request(me, body, refs.includes(body.caseRef.toUpperCase()));
  }

  /** Casos abiertos de esa persona en las colas que la función de quien pide puede trabajar. */
  private async openRefs({ permissions }: StaffPrincipal, accountId: string): Promise<string[]> {
    const refs = await Promise.all([
      permissions.includes('moderation') ? this.moderation.cases.openRefs(accountId) : [],
      permissions.includes('support') ? (this.support?.cases.openRefs(accountId) ?? []) : [],
      permissions.includes('kyc')
        ? this.identity.staff.kycOpen(accountId).then((ids) => ids.map(kycRef))
        : [],
    ]);
    return refs.flat();
  }

  /** Los accesos propios y, solo para seguridad, los que esperan aprobación. */
  @Get('access')
  @RequiresStaff(null)
  async grants(@CurrentStaff() me: StaffPrincipal): Promise<AccessGrantList> {
    const { pending: asked, mine } = await this.staff.grants.list(me.member.id);
    if (!me.permissions.includes('access')) return { pending: [], mine };
    // Quién quiere ver su propia cuenta no se le enseña: tampoco lo podría decidir (PER-14).
    const own = await this.access.ownership(me);
    const pending = asked.filter((grant) => !own(grant.accountId));
    const names = await this.identity.staff.usernames(pending.map((grant) => grant.accountId));
    return {
      pending: pending.map((g) => ({ ...g, username: names.get(g.accountId) ?? null })),
      mine,
    };
  }

  @Post('access/:id')
  @RequiresStaff('access')
  async decide(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(z.object({ approve: z.boolean() }).strict()) body: { approve: boolean },
  ): Promise<AccessGrant> {
    const { pending } = await this.staff.grants.list(me.member.id);
    const asked = pending.filter((grant) => grant.id === id).map((grant) => grant.accountId);
    await this.access.assertNotOwn(me, asked);
    return this.staff.grants.decide(me, id, body.approve);
  }

  @Get('kyc')
  @RequiresStaff('kyc')
  async kyc(@CurrentStaff() me: StaffPrincipal): Promise<StaffKycReview[]> {
    // La propia no la podría abrir (PER-14).
    const own = await this.access.ownership(me);
    const queue = (await this.identity.staff.kycQueue()).filter((r) => !own(r.accountId));
    const proposals = await this.staff.proposals.pending('kyc');
    const seen = queue.map(({ accountId }) => accountId);
    await this.access.record(me, 'Cola de verificación', null, seen);
    return queue.map((review) => ({
      ...review,
      secondPerson: {
        needed: this.needsTwo(review),
        proposal: proposals.get(review.sessionId) ?? null,
      },
    }));
  }

  /** Con doble control, aprobar una identidad con alguna comprobación en duda es cosa de dos. */
  private needsTwo({ checks }: KycReview): boolean {
    return this.staff.proposals.required && !kycClear(checks);
  }

  @Post('kyc/:sessionId')
  @HttpCode(204)
  @RequiresStaff('kyc')
  async decideKyc(
    @CurrentStaff() me: StaffPrincipal,
    @Param('sessionId', new ZodPipe(z.string().min(8).max(100))) sessionId: string,
    @ZodBody(KycDecisionSchema) body: KycDecision,
  ): Promise<void> {
    const review = await this.identity.staff.kycReview(sessionId);
    const { proposals } = this.staff;
    await proposals.assertNone('kyc', sessionId);
    if (body.outcome === 'aprobar' && this.needsTwo(review)) {
      // Lo de alguien menor de edad no lo aprueban ni dos.
      if (!review.checks.adult) throw new LumenError('CONFLICT');
      await this.recordKyc(me, review, 'Verificación: aprobación propuesta');
      const { accountId } = review;
      return proposals.propose(me, { kind: 'kyc', targetId: sessionId, accountId });
    }
    await this.recordKyc(me, review, `Verificación: ${KYC_ACTION[body.outcome]}`);
    await this.identity.staff.decideKyc(sessionId, body);
  }

  /** La aprobación propuesta por otra persona; rechazarla devuelve la verificación a la cola. */
  @Post('kyc/:sessionId/proposal')
  @HttpCode(204)
  @RequiresStaff('kyc')
  async answerKyc(
    @CurrentStaff() me: StaffPrincipal,
    @Param('sessionId', new ZodPipe(z.string().min(8).max(100))) sessionId: string,
    @ZodBody(ProposalAnswerSchema) body: ProposalAnswer,
  ): Promise<void> {
    const review = await this.identity.staff.kycReview(sessionId);
    const answer = body.approve ? 'aprobación confirmada' : 'aprobación no confirmada';
    await this.recordKyc(me, review, `Verificación: ${answer}`);
    await this.staff.proposals.answer(me, 'kyc', sessionId, body, async () => {
      if (body.approve) await this.identity.staff.decideKyc(sessionId, { outcome: 'aprobar' });
    });
  }

  private async recordKyc(me: StaffPrincipal, review: KycReview, action: string): Promise<void> {
    const { accountId } = review;
    const caseRef = kycRef(review.sessionId);
    await this.access.assertNotOwn(me, [accountId], caseRef);
    await this.access.record(me, action, { accountId, caseRef });
  }
}

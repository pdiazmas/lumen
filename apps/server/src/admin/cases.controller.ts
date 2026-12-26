import {
  AppealResolutionSchema,
  CaseNumberSchema,
  CaseDecisionSchema,
  ClosingAnswerSchema,
  ModerationQueueQuerySchema,
  NoticeContentSchema,
  TransparencyPeriodSchema,
  type AppealResolution,
  type CaseNumber,
  type DecisionAction,
  type CaseDecision,
  type ClosingAnswer,
  LumenError,
  type ModerationCase,
  type ModerationQueue,
  type ModerationQueueQuery,
  type NoticeContent,
  type OpenAppeal,
  type ResolvedCase,
  type StaffCase,
  type TransparencyPeriod,
  type TransparencyReport,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Get, Header, HttpCode, Inject, Post, Res, type StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { sendMedia } from '../http/media';
import { IdParam } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { MODERATION, STAFF } from '../moderation/tokens';
import { ZodBody, ZodQuery } from '../security/validation';
import { AdminAccess, decidersOf } from './access';
import { AdminRoutes, CurrentStaff } from './staff.guard';

/** Cómo se llama cada decisión en el registro de accesos, que lo lee una persona. */
const ACTION: Record<DecisionAction, string> = {
  retirar: 'retirar el contenido',
  restringir: 'restringir la cuenta',
  cerrar: 'cerrar la cuenta',
  avisar: 'avisar a la persona',
  'sin-infraccion': 'sin infracción',
};

/** Cola de moderación, decisiones motivadas, reclamaciones y transparencia (d-adm-moderacion). */
@AdminRoutes('moderation', 'moderation')
export class AdminCasesController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(STAFF) private readonly staff: Staff,
    private readonly access: AdminAccess,
  ) {}

  @Get('cases')
  async queue(
    @CurrentStaff() me: StaffPrincipal,
    @ZodQuery(ModerationQueueQuerySchema) q: ModerationQueueQuery,
  ): Promise<ModerationQueue> {
    const { cases, total, next } = await this.moderation.cases.queue(q.origin, q.after);
    const theirs = await this.uninvolved(me, cases);
    return {
      cases: await this.moderation.decisions.withMine(me.member.id, theirs),
      total: total - cases.length + theirs.length,
      next,
    };
  }

  /** Cierres de cuenta que esperan a una segunda persona (SEG-56). */
  @Get('cases/closings')
  async closings(@CurrentStaff() me: StaffPrincipal): Promise<ModerationCase[]> {
    const ids = [...(await this.staff.proposals.pending('cierre')).keys()];
    const items = await Promise.all(ids.map((id) => this.moderation.cases.summary(id)));
    return this.uninvolved(me, items);
  }

  /** Los últimos decididos, por si hay que reabrir uno cerrado por error. */
  @Get('cases/resolved')
  async resolved(@CurrentStaff() me: StaffPrincipal): Promise<ResolvedCase[]> {
    const items = await this.uninvolved(me, await this.moderation.cases.resolved());
    const team = await this.staff.team.named(items.flatMap((item) => decidersOf(item.decision)));
    const names = new Map(team.map(({ id, name }) => [id, name]));
    return items.map(({ decision, ...item }) => ({
      ...item,
      action: decision.action,
      decidedAt: decision.decidedAt.toISOString(),
      by: decidersOf(decision).flatMap((id) => names.get(id) ?? []),
    }));
  }

  /** A qué caso lleva el número que da quien escribe. */
  @Get('cases/numbered')
  async numbered(@ZodQuery(CaseNumberSchema) q: CaseNumber): Promise<{ id: string }> {
    return { id: await this.moderation.cases.byRef(q.n) };
  }

  /** Abrir un caso da acceso temporal a esa persona y queda en el registro. */
  @Get('cases/:id')
  async detail(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<StaffCase> {
    const detail = await this.moderation.cases.detail(id);
    const { case: item, appeals } = detail;
    const open = item.status === 'abierto' || appeals.some((a) => a.status === 'abierta');
    await this.access.record(me, 'Caso de moderación', await this.accessTo(me, item, open));
    const proposal = (await this.staff.proposals.pending('cierre')).get(id) ?? null;
    const [queued] = await this.moderation.decisions.withMine(me.member.id, [item]);
    const deciders = detail.decisions.flatMap(decidersOf);
    const { accountId } = item;
    const account = accountId ? await this.identity.staff.accountIfAny(accountId) : null;
    return {
      ...detail,
      username: account?.username ?? null,
      verification: account?.verification ?? null,
      deciders: await this.staff.team.named(deciders),
      mine: queued!.mine,
      secondPerson: { needed: this.staff.proposals.required, proposal },
    };
  }

  /** La foto o el vídeo denunciado: hace falta verlo para decidir. Queda en el registro, como abrir el caso. */
  @Get('cases/:id/media/:mediaId')
  @Header('Cache-Control', 'private, no-store')
  async media(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @IdParam('mediaId') mediaId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { case: item, appeals } = await this.moderation.cases.detail(id);
    const open = item.status === 'abierto' || appeals.some((a) => a.status === 'abierta');
    await this.access.record(me, 'Foto o vídeo denunciado', await this.accessTo(me, item, open));
    return sendMedia(await this.moderation.cases.evidenceMedia(id, mediaId), res);
  }

  /** Con doble control, cerrar una cuenta se propone; mientras otra persona contesta, queda restringida. */
  @Post('cases/:id/decision')
  @HttpCode(204)
  async decide(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(CaseDecisionSchema) { seen, ...body }: CaseDecision,
  ): Promise<void> {
    const item = await this.moderation.cases.summary(id);
    if (item.status !== 'abierto') throw new LumenError('CONFLICT');
    const { proposals } = this.staff;
    const grant = await this.accessTo(me, item, true);
    if (body.action === 'cerrar' && item.accountId && proposals.required) {
      await this.access.record(me, 'Cierre de cuenta propuesto', grant);
      const { accountId } = item;
      return proposals.propose(
        me,
        { kind: 'cierre', targetId: id, accountId, decision: body },
        () => this.moderation.decisions.hold(id, me.member.id, body, seen),
      );
    }
    await this.access.record(me, `Decisión: ${ACTION[body.action]}`, grant);
    const { accountId } = item;
    const isClosed = async () =>
      !!accountId && (await this.identity.staff.accountIfAny(accountId))?.status === 'cerrada';
    const wasClosed = await isClosed();
    await this.moderation.decisions.decide(id, me.member.id, body, { seen });
    // Lo último que supo es que se la habían cerrado (REG10-02).
    if (accountId && wasClosed && !(await isClosed()))
      await this.identity.staff.tell(accountId, 'account_reopened');
  }

  @Post('cases/:id/proposal')
  @HttpCode(204)
  async answer(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(ClosingAnswerSchema) { seen, ...body }: ClosingAnswer,
  ): Promise<void> {
    const item = await this.moderation.cases.summary(id);
    const action = `Cierre de cuenta ${body.approve ? 'aprobado' : 'rechazado'}`;
    await this.access.record(me, action, await this.accessTo(me, item, true));
    const { decisions } = this.moderation;
    await this.staff.proposals.answer(me, 'cierre', id, body, ({ by, decision }) =>
      body.approve
        ? decisions.decide(id, by.id, decision!, { approvedBy: me.member.id, seen })
        : decisions.release(id),
    );
  }

  /** Dice de qué contenido trata un aviso cuya dirección no llevaba a él; devuelve el caso que queda. */
  @Post('cases/:id/content')
  @HttpCode(200)
  async link(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(NoticeContentSchema) body: NoticeContent,
  ): Promise<{ id: string }> {
    const { ref } = await this.moderation.cases.summary(id);
    await this.access.record(me, 'Aviso vinculado a su contenido', {
      accountId: null,
      caseRef: ref,
    });
    return { id: await this.moderation.intake.link(id, body.url) };
  }

  /** Vuelve a poner en la cola un caso decidido por error; devuelve el que queda en ella. */
  @Post('cases/:id/reopen')
  @HttpCode(200)
  async reopen(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
  ): Promise<{ id: string }> {
    const item = await this.moderation.cases.summary(id);
    await this.assertUninvolved(me, item);
    await this.access.record(me, 'Caso de moderación reabierto', {
      accountId: item.accountId,
      caseRef: item.ref,
    });
    return { id: await this.moderation.decisions.reopen(id) };
  }

  @Get('appeals')
  async appeals(@CurrentStaff() me: StaffPrincipal): Promise<OpenAppeal[]> {
    const open = await this.moderation.decisions.openAppeals(me.member.id);
    const theirs = new Set(
      await this.uninvolved(
        me,
        open.map((appeal) => appeal.case),
      ),
    );
    return open.filter((appeal) => theirs.has(appeal.case));
  }

  @Post('appeals/:id')
  @HttpCode(204)
  async resolve(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(AppealResolutionSchema) body: AppealResolution,
  ): Promise<void> {
    const item = await this.moderation.decisions.caseOfAppeal(id);
    const grant = await this.accessTo(me, item, true);
    const outcome = body.outcome === 'revocada' ? 'aceptada' : 'desestimada';
    await this.access.record(me, `Reclamación ${outcome}`, grant);
    // Se mira antes: darle la razón puede reabrir la cuenta, y seguiría sin saberlo.
    const { accountId } = item;
    const cutOff =
      !!accountId && (await this.identity.staff.isCutOff(accountId).catch(() => false));
    const claimant = await this.moderation.decisions.resolveAppeal(id, me.member.id, body);
    if (
      (cutOff && claimant === accountId) ||
      (await this.identity.staff.isCutOff(claimant).catch(() => false))
    )
      await this.identity.staff.tell(claimant, 'appeal_answered');
    // Con la razón dada a la persona, un cierre propuesto en ese caso ya no viene a cuento.
    if (body.outcome === 'revocada') await this.staff.proposals.withdraw('cierre', item.id);
  }

  /** Acceso a la persona afectada por el caso; un aviso de un enlace no tiene a nadie detrás. */
  private async accessTo(me: StaffPrincipal, item: ModerationCase, justified: boolean) {
    await this.assertUninvolved(me, item);
    return item.accountId
      ? this.access.forCase(me, item.accountId, item.ref, justified)
      : { accountId: null, caseRef: item.ref };
  }

  /** Los que no le afectan: el suyo no lo podría abrir y se quedaría el primero para siempre. */
  private async uninvolved<T extends ModerationCase>(me: StaffPrincipal, items: T[]): Promise<T[]> {
    const own = await this.access.ownership(me);
    const parties = await this.moderation.cases.partiesOf(items);
    const about = new Set(parties.flatMap(({ caseId, id }) => (own(id) ? [caseId] : [])));
    return items.filter((item) => !about.has(item.id));
  }

  private async assertUninvolved(me: StaffPrincipal, { id, ref }: ModerationCase) {
    await this.access.assertNotOwn(me, await this.moderation.cases.parties(id), ref);
  }

  @Get('transparency')
  transparency(
    @ZodQuery(TransparencyPeriodSchema) q: TransparencyPeriod,
  ): Promise<TransparencyReport> {
    return this.moderation.transparency.report(new Date(q.from), new Date(q.to));
  }
}

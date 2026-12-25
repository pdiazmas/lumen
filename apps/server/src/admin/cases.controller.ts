import {
  AppealResolutionSchema,
  CaseNumberSchema,
  DecisionRequestSchema,
  IdSchema,
  ModerationOriginSchema,
  NoticeContentSchema,
  ProposalAnswerSchema,
  type AppealResolution,
  type CaseNumber,
  type DecisionRequest,
  LumenError,
  type ModerationCase,
  type ModerationQueue,
  type NoticeContent,
  type OpenAppeal,
  type ProposalAnswer,
  type StaffCase,
  type TransparencyReport,
} from '@lumen/contracts';
import type { Moderation } from '@lumen/moderation';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Get, HttpCode, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { IdParam } from '../http/routes';
import { MODERATION, STAFF } from '../moderation/tokens';
import { ZodBody, ZodQuery } from '../security/validation';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff } from './staff.guard';

const PeriodSchema = z
  .object({ from: z.iso.datetime(), to: z.iso.datetime() })
  .strict()
  // Al revés saldría todo a cero, como un informe bueno; y PostgreSQL no tiene año 0.
  .refine(({ from, to }) => from >= '2020' && Date.parse(from) < Date.parse(to));
const QueueQuery = z
  .object({ origin: ModerationOriginSchema.optional(), after: IdSchema.optional() })
  .strict();

/** Cola de moderación, decisiones motivadas, reclamaciones y transparencia (d-adm-moderacion). */
@AdminRoutes('moderation', 'moderation')
export class AdminCasesController {
  constructor(
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(STAFF) private readonly staff: Staff,
    private readonly access: AdminAccess,
  ) {}

  @Get('cases')
  queue(@ZodQuery(QueueQuery) q: z.infer<typeof QueueQuery>): Promise<ModerationQueue> {
    return this.moderation.cases.queue(q.origin, q.after);
  }

  /** Cierres de cuenta que esperan a una segunda persona (SEG-56). */
  @Get('cases/closings')
  async closings(): Promise<ModerationCase[]> {
    const ids = [...(await this.staff.proposals.pending('cierre')).keys()];
    return Promise.all(ids.map((id) => this.moderation.cases.summary(id)));
  }

  /** Los últimos decididos, por si hay que reabrir uno cerrado por error. */
  @Get('cases/resolved')
  resolved(): Promise<ModerationCase[]> {
    return this.moderation.cases.resolved();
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
    return { ...detail, secondPerson: { needed: this.staff.proposals.required, proposal } };
  }

  /** Con doble control, cerrar una cuenta se propone; mientras otra persona contesta, queda restringida. */
  @Post('cases/:id/decision')
  @HttpCode(204)
  async decide(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(DecisionRequestSchema) body: DecisionRequest,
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
        () => this.moderation.decisions.hold(id, me.member.id, body),
      );
    }
    await this.access.record(me, `Decisión: ${body.action}`, grant);
    await this.moderation.decisions.decide(id, me.member.id, body);
  }

  @Post('cases/:id/proposal')
  @HttpCode(204)
  async answer(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(ProposalAnswerSchema) body: ProposalAnswer,
  ): Promise<void> {
    const item = await this.moderation.cases.summary(id);
    const action = `Cierre de cuenta ${body.approve ? 'aprobado' : 'rechazado'}`;
    await this.access.record(me, action, await this.accessTo(me, item, true));
    const { decisions } = this.moderation;
    await this.staff.proposals.answer(me, 'cierre', id, body, ({ by, decision }) =>
      body.approve ? decisions.decide(id, by.id, decision!, me.member.id) : decisions.release(id),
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

  /** Vuelve a poner en la cola un caso decidido por error. */
  @Post('cases/:id/reopen')
  @HttpCode(204)
  async reopen(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    const item = await this.moderation.cases.summary(id);
    await this.assertUninvolved(me, item);
    await this.access.record(me, 'Caso de moderación reabierto', {
      accountId: item.accountId,
      caseRef: item.ref,
    });
    await this.moderation.decisions.reopen(id);
  }

  @Get('appeals')
  appeals(): Promise<OpenAppeal[]> {
    return this.moderation.decisions.openAppeals();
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
    await this.access.record(me, `Reclamación ${body.outcome}`, grant);
    await this.moderation.decisions.resolveAppeal(id, me.member.id, body);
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

  private async assertUninvolved(me: StaffPrincipal, { id, ref }: ModerationCase) {
    await this.access.assertNotOwn(me, await this.moderation.cases.parties(id), ref);
  }

  @Get('transparency')
  transparency(
    @ZodQuery(PeriodSchema) q: z.infer<typeof PeriodSchema>,
  ): Promise<TransparencyReport> {
    return this.moderation.transparency.report(new Date(q.from), new Date(q.to));
  }
}

import {
  AppealResolutionSchema,
  DecisionRequestSchema,
  ModerationOriginSchema,
  type AppealResolution,
  type CaseDetail,
  type DecisionRequest,
  type ModerationCase,
  type TransparencyReport,
} from '@lumen/contracts';
import type { Moderation } from '@lumen/moderation';
import type { StaffPrincipal } from '@lumen/staff';
import { Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { IdParam } from '../http/routes';
import { MODERATION } from '../moderation/tokens';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff } from './staff.guard';

const PeriodSchema = z.object({ from: z.iso.datetime(), to: z.iso.datetime() }).strict();
const OriginQuery = z.object({ origin: ModerationOriginSchema.optional() }).strict();

/** Cola de moderación, decisiones motivadas, reclamaciones y transparencia (d-adm-moderacion). */
@AdminRoutes('moderation', 'moderation')
export class AdminCasesController {
  constructor(
    @Inject(MODERATION) private readonly moderation: Moderation,
    private readonly access: AdminAccess,
  ) {}

  @Get('cases')
  queue(@ZodQuery(OriginQuery) q: z.infer<typeof OriginQuery>): Promise<ModerationCase[]> {
    return this.moderation.cases.queue(q.origin);
  }

  /** Abrir un caso da acceso temporal a esa persona y queda en el registro. */
  @Get('cases/:id')
  async detail(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<CaseDetail> {
    const detail = await this.moderation.cases.detail(id);
    const { case: item, appeals } = detail;
    const grant = item.accountId
      ? await this.access.forCase(
          me,
          item.accountId,
          item.ref,
          item.status === 'abierto' || appeals.some((a) => a.status === 'abierta'),
        )
      : null;
    await this.access.record(me, 'Caso de moderación', grant);
    return detail;
  }

  @Post('cases/:id/decision')
  @HttpCode(204)
  async decide(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(DecisionRequestSchema) body: DecisionRequest,
  ): Promise<void> {
    const { case: item } = await this.moderation.cases.detail(id);
    const grant = item.accountId
      ? await this.access.forCase(me, item.accountId, item.ref, item.status === 'abierto')
      : null;
    await this.moderation.decisions.decide(id, me.member.id, body);
    await this.access.record(me, `Decisión: ${body.action}`, grant);
  }

  @Get('appeals')
  async appeals(): Promise<ModerationCase[]> {
    const open = await this.moderation.decisions.openAppeals();
    const rows = await Promise.all(open.map((a) => this.moderation.cases.find(a.caseId)));
    return this.moderation.cases.withCounts(rows);
  }

  @Post('appeals/:id')
  @HttpCode(204)
  async resolve(
    @CurrentStaff() me: StaffPrincipal,
    @Param('id', new ZodPipe(z.uuid())) id: string,
    @ZodBody(AppealResolutionSchema) body: AppealResolution,
  ): Promise<void> {
    await this.moderation.decisions.resolveAppeal(id, me.member.id, body);
    await this.access.record(me, `Reclamación ${body.outcome}`, null);
  }

  @Get('transparency')
  transparency(
    @ZodQuery(PeriodSchema) q: z.infer<typeof PeriodSchema>,
  ): Promise<TransparencyReport> {
    return this.moderation.transparency.report(new Date(q.from), new Date(q.to));
  }
}

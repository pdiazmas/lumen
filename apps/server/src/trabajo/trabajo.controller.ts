import {
  ApplicantQuerySchema,
  type ApplicantQuery,
  ApplicationCreateSchema,
  ApplicationStatusUpdateSchema,
  CompanyCreateSchema,
  APP_CONTRACT_HEADER,
  CompanyMemberAddSchema,
  CompanyMemberRoleSchema,
  type CompanyMemberRole,
  CompanyOwnerSchema,
  FIRST_COMPANY_ACTIONS,
  TRABAJO_LATER_FIELDS,
  CompanyVenueSchema,
  ContractOfferSchema,
  JobCreateSchema,
  JobQuerySchema,
  CompanyActivityQuerySchema,
  JobSearchSchema,
  FROM_JOB_REASON,
  JobReportSchema,
  LumenError,
  mayExclude,
  offerTexts,
  RankedPageQuerySchema,
  ShiftPaymentSchema,
  WorkProfileInputSchema,
  WorkedHoursSchema,
  WorkRatingSchema,
  type ApplicantList,
  type Application,
  type ApplicationCreate,
  type ApplicationList,
  type SentApplication,
  type ApplicationStatusUpdate,
  type Company,
  type CompanyActivityList,
  type CompanyActivityQuery,
  type CompanyCreate,
  type CompanyStats,
  type CompanyMemberAdd,
  type CompanyMemberList,
  type CompanyOwner,
  type CompanyVenue,
  type ContractOffer,
  type Job,
  type JobAlert,
  type JobAlertList,
  type JobCreate,
  type JobList,
  type JobQuery,
  type JobReport,
  type JobSearch,
  type MyCompany,
  type MyCompanyList,
  type RankedPageQuery,
  type ShiftPayment,
  type WorkContract,
  type WorkContractList,
  type WorkSettlement,
  type WorkProfile,
  type WorkProfileInput,
  type WorkProfileState,
  type WorkedHours,
  type WorkRating,
} from '@lumen/contracts';
import type { Comida } from '@lumen/comida';
import type { Trabajo } from '@lumen/trabajo';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Post,
  Put,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  CurrentPrincipal,
  IdParam,
  AllowUnverified,
  NeedsPillar,
  PillarRoute,
  ZodBody,
  ZodQuery,
  perHour,
  type Principal,
} from '../http/pillar';
import { LaterFields } from '../http/later-fields';
import { AllowClosed, RecentlyConfirmed } from '../security/decorators';
import { COMIDA } from '../comida/tokens';
import { ReportForwarder } from '../moderation/forwarder';
import { TRABAJO } from './tokens';

/** Inscribirse en masa es la señal típica de un bot: límite bajo por hora. */
const APPLY_THROTTLE = perHour(40);
const WRITE_THROTTLE = perHour(60);
/** Repasar de una sentada las candidaturas de varias ofertas es el trabajo normal de una empresa. */
const REVIEW_THROTTLE = perHour(600);
/** Buscar ofertas: de sobra para una persona, corto para quien rastrea el catálogo. */
const SEARCH_THROTTLE = perHour(900);
/** Publicar y denunciar son lo que más se abusa (TRA-36). */
const PUBLISH_THROTTLE = perHour(20);
const REPORT_THROTTLE = perHour(20);
/** Contratar y pagar a la gente de un evento es una tarde de trabajo, no un abuso. */
const STAFFING_THROTTLE = perHour(200);

/** Lado de quien busca empleo: perfil, ofertas, candidaturas y alertas (TRA-01 a 15, 20, 22, 36). */
@Controller('v1/trabajo')
@LaterFields(...TRABAJO_LATER_FIELDS)
@PillarRoute('trabajo')
export class TrabajoController {
  constructor(
    @Inject(TRABAJO) private readonly trabajo: Trabajo,
    private readonly reports: ReportForwarder,
  ) {}

  @AllowUnverified()
  @Get('profile')
  async profile(@CurrentPrincipal() me: Principal): Promise<WorkProfileState> {
    const [profile, stars] = await Promise.all([
      this.trabajo.profiles.get(me.accountId),
      this.trabajo.ratings.ofWorkers([me.accountId]),
    ]);
    const workRating = stars.get(me.accountId);
    return { profile, ...(workRating ? { workRating } : {}) };
  }

  @AllowUnverified()
  @Put('profile')
  @Throttle(WRITE_THROTTLE)
  saveProfile(
    @CurrentPrincipal() me: Principal,
    @ZodBody(WorkProfileInputSchema) body: WorkProfileInput,
  ): Promise<WorkProfile> {
    return this.trabajo.profiles.save(me.accountId, body);
  }

  @Get('jobs')
  @Throttle(SEARCH_THROTTLE)
  jobs(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(JobSearchSchema) query: JobSearch,
  ): Promise<JobList> {
    return this.trabajo.jobs.search(me.accountId, query);
  }

  @Get('jobs/recommended')
  recommended(@CurrentPrincipal() me: Principal): Promise<JobList> {
    return this.trabajo.jobs.recommended(me.accountId);
  }

  @Get('jobs/:id')
  job(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Job> {
    return this.trabajo.jobs.get(me.accountId, id);
  }

  @Post('jobs/:id/applications')
  @Throttle(APPLY_THROTTLE)
  apply(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ApplicationCreateSchema) body: ApplicationCreate,
  ): Promise<Application> {
    return this.trabajo.applications.apply(me.accountId, id, body);
  }

  @Post('jobs/:id/reports')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  async report(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(JobReportSchema) body: JobReport,
  ): Promise<void> {
    const { accountId, text } = await this.trabajo.moderation.report(me.accountId, id, body);
    await this.reports.report({
      origin: 'trabajo',
      target: 'oferta',
      targetId: id,
      accountId,
      reporterId: me.accountId,
      reason: FROM_JOB_REASON[body.reason],
      sourceId: null,
      text,
    });
  }

  /** Una empresa entera: el caso va sobre quien responde de ella (TRV-07). */
  @Post('companies/:id/reports')
  @HttpCode(204)
  @Throttle(REPORT_THROTTLE)
  async reportCompany(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(JobReportSchema) body: JobReport,
  ): Promise<void> {
    const reported = await this.trabajo.moderation.reportCompany(me.accountId, id);
    await this.reports.report({
      ...reported,
      origin: 'trabajo',
      target: 'cuenta',
      targetId: id,
      reporterId: me.accountId,
      reason: FROM_JOB_REASON[body.reason],
      sourceId: null,
    });
  }

  @Get('applications')
  applications(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(RankedPageQuerySchema) { after }: RankedPageQuery,
  ): Promise<ApplicationList> {
    return this.trabajo.applications.list(me.accountId, after);
  }

  @Get('applications/:id')
  sent(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<SentApplication> {
    return this.trabajo.applications.sent(me.accountId, id);
  }

  @Delete('applications/:id')
  @HttpCode(204)
  withdraw(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.applications.withdraw(me.accountId, id);
  }

  @Get('alerts')
  async alerts(@CurrentPrincipal() me: Principal): Promise<JobAlertList> {
    return { alerts: await this.trabajo.alerts.list(me.accountId) };
  }

  @Post('alerts')
  @Throttle(WRITE_THROTTLE)
  addAlert(
    @CurrentPrincipal() me: Principal,
    @ZodBody(JobQuerySchema) body: JobQuery,
  ): Promise<JobAlert> {
    return this.trabajo.alerts.add(me.accountId, body);
  }

  /** Abre la alerta: sus ofertas, y el contador de nuevas vuelve a cero. */
  @Post('alerts/:id/opening')
  @HttpCode(200)
  openAlert(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<JobList> {
    return this.trabajo.alerts.open(me.accountId, id);
  }

  @Delete('alerts/:id')
  @HttpCode(204)
  removeAlert(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.alerts.remove(me.accountId, id);
  }

  @Get('companies/:id')
  company(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Company> {
    return this.trabajo.jobs.company(me.accountId, id);
  }

  /** Ofertas abiertas de un restaurante de Comida, para su ficha (TRA-29). */
  @Get('restaurants/:id/jobs')
  async restaurantJobs(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<JobList> {
    return { jobs: await this.trabajo.jobs.ofRestaurant(me.accountId, id) };
  }

  @Get('contracts')
  contracts(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(RankedPageQuerySchema) { after }: RankedPageQuery,
  ): Promise<WorkContractList> {
    return this.trabajo.contracts.listMine(me.accountId, after);
  }

  /** También con la cuenta cerrada: para borrarla hay que haber pagado lo que se debe. */
  @Get('settlement')
  @AllowClosed()
  settlement(@CurrentPrincipal() me: Principal): Promise<WorkSettlement> {
    return this.trabajo.contracts.settlement(me.accountId);
  }

  @Post('contracts/:id/signature')
  @HttpCode(200)
  @Throttle(WRITE_THROTTLE)
  sign(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<WorkContract> {
    return this.trabajo.contracts.sign(me.accountId, id);
  }

  /** Rechaza, renuncia, anula o pide anular, según quién lo pide y si ya está firmado. */
  @Post('contracts/:id/cancellation')
  @AllowClosed()
  @HttpCode(200)
  @Throttle(WRITE_THROTTLE)
  cancel(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<WorkContract> {
    return this.trabajo.contracts.cancel(me.accountId, id);
  }

  /** Propone otras horas que las firmadas, o acepta las que propone la otra parte. */
  @Put('contracts/:id/hours')
  @AllowClosed()
  @Throttle(WRITE_THROTTLE)
  agreeHours(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(WorkedHoursSchema) { hours }: WorkedHours,
  ): Promise<WorkContract> {
    return this.trabajo.contracts.agreeHours(me.accountId, id, hours);
  }

  /** Valora a la otra parte: la persona a la empresa o quien gestiona la empresa a la persona. */
  @Post('contracts/:id/ratings')
  @HttpCode(200)
  @Throttle(WRITE_THROTTLE)
  rate(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(WorkRatingSchema) body: WorkRating,
  ): Promise<WorkContract> {
    return this.trabajo.contracts.rate(me.accountId, id, body);
  }
}

/**
 * Lado de la empresa: publicar con salario obligatorio, ver candidatos y mover su estado, y el
 * registro de actividad (TRA-16, TRA-33, EMP-01, EMP-08). Cada ruta comprueba el rol en el pilar.
 */
@Controller('v1/trabajo/employer')
@LaterFields(...TRABAJO_LATER_FIELDS)
@PillarRoute('trabajo')
export class TrabajoCompanyController {
  constructor(
    @Inject(TRABAJO) private readonly trabajo: Trabajo,
    private readonly reports: ReportForwarder,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
  ) {}

  /**
   * Enlaza la empresa con un restaurante de Comida (TRA-29). El restaurante tiene que ser de la
   * misma cuenta: se pregunta a Comida aquí, porque los pilares no se conocen entre sí.
   */
  @Put('companies/:id/restaurant')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  async setRestaurant(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CompanyVenueSchema) { restaurantId }: CompanyVenue,
  ): Promise<void> {
    const mine =
      restaurantId === null || (await this.comida?.owners.owns(me.accountId, restaurantId));
    if (!mine) throw new LumenError('NOT_FOUND');
    await this.trabajo.companies.setRestaurant(me.accountId, id, restaurantId);
  }

  /** El equipo de la empresa (EMP-01): lo ve quien gestiona; lo cambia el propietario y cada uno se va cuando quiere. */
  @Get('companies/:id/members')
  async members(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<CompanyMemberList> {
    return { members: await this.trabajo.companies.team(me.accountId, id) };
  }

  @Post('companies/:id/members')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  addMember(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CompanyMemberAddSchema) body: CompanyMemberAdd,
  ): Promise<void> {
    return this.trabajo.companies.addMember(me.accountId, id, body);
  }

  @Put('companies/:id/members/:accountId')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  setRole(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @IdParam('accountId') accountId: string,
    @ZodBody(CompanyMemberRoleSchema) body: CompanyMemberRole,
  ): Promise<void> {
    return this.trabajo.companies.setRole(me.accountId, id, accountId, body);
  }

  @Delete('companies/:id/members/:accountId')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  removeMember(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @IdParam('accountId') accountId: string,
  ): Promise<void> {
    return this.trabajo.companies.removeMember(me.accountId, id, accountId);
  }

  @Get('companies')
  async mine(@CurrentPrincipal() me: Principal): Promise<MyCompanyList> {
    return { companies: await this.trabajo.companies.mine(me.accountId) };
  }

  /** Empresas que me han invitado a su equipo y esperan respuesta (SEG-36). */
  @Get('invitations')
  async invitations(@CurrentPrincipal() me: Principal): Promise<MyCompanyList> {
    return { companies: await this.trabajo.companies.invitations(me.accountId) };
  }

  @Post('invitations/:id')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  acceptInvitation(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.companies.answerInvitation(me.accountId, id, true);
  }

  @Delete('invitations/:id')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  declineInvitation(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.companies.answerInvitation(me.accountId, id, false);
  }

  @Post('companies')
  @Throttle(PUBLISH_THROTTLE)
  create(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CompanyCreateSchema) body: CompanyCreate,
  ): Promise<MyCompany> {
    return this.trabajo.companies.create(me.accountId, body);
  }

  /** Los datos públicos de la empresa: los cambia su propietario (TRA-22). */
  @Put('companies/:id')
  @Throttle(PUBLISH_THROTTLE)
  update(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CompanyCreateSchema) body: CompanyCreate,
  ): Promise<MyCompany> {
    return this.trabajo.companies.update(me.accountId, id, body);
  }

  /** Dar la empresa a otra persona no tiene vuelta atrás: antes se confirma la identidad. */
  @Put('companies/:id/owner')
  @RecentlyConfirmed()
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  offerCompany(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CompanyOwnerSchema) { accountId }: CompanyOwner,
  ): Promise<void> {
    return this.trabajo.companies.offer(me.accountId, id, accountId);
  }

  /** Quien recibe la empresa acepta; hasta entonces sigue siendo de quien la ofrece. */
  @Post('companies/:id/owner')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  acceptOffer(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.companies.acceptOffer(me.accountId, id);
  }

  @Delete('companies/:id/owner')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  dropOffer(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.companies.dropOffer(me.accountId, id);
  }

  @Get('companies/:id/jobs')
  jobs(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(RankedPageQuerySchema) { after }: RankedPageQuery,
  ): Promise<JobList> {
    return this.trabajo.jobs.ofCompany(me.accountId, id, after);
  }

  @Post('companies/:id/jobs')
  @Throttle(PUBLISH_THROTTLE)
  async publish(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(JobCreateSchema) body: JobCreate,
  ): Promise<Job> {
    return this.checked(await this.trabajo.jobs.publish(me.accountId, id, body));
  }

  /**
   * Lo que parece excluir a alguien, o viene de una empresa con otra oferta retirada, se publica, pero
   * lo mira una persona de LUMEN (TRV-07).
   */
  private async checked(job: Job): Promise<Job> {
    const excludes = offerTexts(job).some(mayExclude);
    if (excludes || (await this.trabajo.moderation.hasHidden(job.company.id))) {
      const owner = await this.trabajo.moderation.ownerOf('oferta', job.id);
      await this.reports.flag(
        { origin: 'trabajo', target: 'oferta', targetId: job.id, accountId: owner!.accountId },
        excludes ? 'discriminacion' : 'fraude',
      );
    }
    return job;
  }

  @Get('companies/:id/stats')
  stats(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<CompanyStats> {
    return this.trabajo.stats.ofCompany(me.accountId, id);
  }

  @Get('companies/:id/activity')
  async activity(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(CompanyActivityQuerySchema) { after }: CompanyActivityQuery,
    @Headers(APP_CONTRACT_HEADER) contract?: string,
  ): Promise<CompanyActivityList> {
    const page = await this.trabajo.companies.activity(me.accountId, id, after);
    if (contract) return page;
    // La primera app rechaza el registro entero si trae un apunte que no conoce.
    return {
      ...page,
      activity: page.activity
        .map((entry) => ({
          ...entry,
          action: entry.action.startsWith('candidatura-')
            ? ('candidatura-actualizada' as const)
            : entry.action,
        }))
        .filter((entry) => FIRST_COMPANY_ACTIONS.includes(entry.action)),
    };
  }

  @Put('jobs/:id')
  @Throttle(WRITE_THROTTLE)
  async updateJob(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(JobCreateSchema) body: JobCreate,
  ): Promise<Job> {
    return this.checked(await this.trabajo.jobs.update(me.accountId, id, body));
  }

  @Post('jobs/:id/reopening')
  @HttpCode(204)
  @Throttle(PUBLISH_THROTTLE)
  reopen(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.jobs.reopen(me.accountId, id);
  }

  @Post('jobs/:id/closing')
  @HttpCode(204)
  close(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.trabajo.jobs.close(me.accountId, id);
  }

  @LaterFields('hired')
  @Get('jobs/:id/applicants')
  applicants(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(ApplicantQuerySchema) query: ApplicantQuery,
  ): Promise<ApplicantList> {
    return this.trabajo.applications.applicants(me.accountId, id, query);
  }

  @Put('applications/:id/status')
  @HttpCode(204)
  @Throttle(REVIEW_THROTTLE)
  setStatus(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ApplicationStatusUpdateSchema) body: ApplicationStatusUpdate,
  ): Promise<void> {
    return this.trabajo.applications.setStatus(me.accountId, id, body.status);
  }

  @Post('applications/:id/contract')
  @Throttle(STAFFING_THROTTLE)
  offer(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ContractOfferSchema) body: ContractOffer,
  ): Promise<WorkContract> {
    return this.trabajo.contracts.offer(me.accountId, id, body);
  }

  @Get('companies/:id/contracts')
  contracts(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(RankedPageQuerySchema) { after }: RankedPageQuery,
  ): Promise<WorkContractList> {
    return this.trabajo.contracts.ofCompany(me.accountId, id, after);
  }

  /** Tiene su propio tope diario y, antes de pagar, se confirma la identidad (R7A-05). */
  @Post('contracts/:id/payment')
  @AllowClosed()
  @RecentlyConfirmed()
  @NeedsPillar('banco')
  @HttpCode(200)
  @Throttle(STAFFING_THROTTLE)
  pay(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    // La app sigue mandando su clave; la operación se identifica por el contrato.
    @ZodBody(ShiftPaymentSchema) _body: ShiftPayment,
  ): Promise<WorkContract> {
    return this.trabajo.contracts.pay(me.accountId, id);
  }
}

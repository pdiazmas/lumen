import {
  FROM_DATING_REASON,
  DatingReportSchema,
  LikeRequestSchema,
  LocationUpdateSchema,
  PassRequestSchema,
  type DatingReport,
  type Discover,
  type LikeRequest,
  type LikeResult,
  type LocationUpdate,
  type Match,
  type MatchIds,
  type Matches,
  type PassRequest,
} from '@lumen/contracts';
import type { Citas } from '@lumen/citas';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { ReportForwarder, reportFrom } from '../moderation/forwarder';
import { AllowRemoved } from './removed.guard';
import { CitasEndpoints, CitasRoutes } from './routes';
import { CITAS } from './tokens';

const DISCOVER_THROTTLE = perHour(600);
const SWIPE_THROTTLE = perHour(600);
const LOCATION_THROTTLE = perHour(60);
const REPORT_THROTTLE = perHour(20);

/** Descubrir, likes, pasar, matches y denuncias (CIT-05 a CIT-07, CIT-10, CIT-24, CIT-38). */
@CitasRoutes()
export class CitasDiscoveryController extends CitasEndpoints {
  constructor(
    @Inject(CITAS) citas: Citas,
    private readonly reports: ReportForwarder,
  ) {
    super(citas);
  }

  @Get('discover')
  @Throttle(DISCOVER_THROTTLE)
  discover(@CurrentPrincipal() me: Principal): Promise<Discover> {
    return this.citas.discovery.discover(me.accountId);
  }

  @Post('likes')
  @HttpCode(200)
  @Throttle(SWIPE_THROTTLE)
  like(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LikeRequestSchema) body: LikeRequest,
  ): Promise<LikeResult> {
    return this.citas.likes.like(me.accountId, body);
  }

  @Post('passes')
  @HttpCode(204)
  @Throttle(SWIPE_THROTTLE)
  async pass(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PassRequestSchema) body: PassRequest,
  ): Promise<void> {
    await this.citas.likes.pass(me.accountId, body.targetId);
  }

  /** Ubicación del móvil: se guarda en una cuadrícula de unos 5 km. */
  @Put('location')
  @HttpCode(204)
  @Throttle(LOCATION_THROTTLE)
  async locate(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LocationUpdateSchema) body: LocationUpdate,
  ): Promise<void> {
    await this.citas.locate(me.accountId, body);
  }

  @Get('matches')
  @Throttle(DISCOVER_THROTTLE)
  matches(@CurrentPrincipal() me: Principal): Promise<Matches> {
    return this.citas.matches.list(me.accountId);
  }

  /** Con quién hay match, para saber qué chats de Citas siguen abiertos. */
  @Get('matches/ids')
  @AllowRemoved()
  @Throttle(DISCOVER_THROTTLE)
  matchIds(@CurrentPrincipal() me: Principal): Promise<MatchIds> {
    return this.citas.matches.ids(me.accountId);
  }

  @Get('matches/:accountId')
  @Throttle(DISCOVER_THROTTLE)
  match(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<Match> {
    return this.citas.matches.one(me.accountId, accountId);
  }

  /** Deshacer el match: los dos dejan de verse y el chat de Citas se borra en los dos móviles. */
  @Delete('matches/:accountId')
  @AllowRemoved()
  @HttpCode(204)
  @Throttle(SWIPE_THROTTLE)
  async unmatch(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<void> {
    await this.citas.matches.unmatch(me.accountId, accountId);
  }

  /** Denunciar un perfil: queda para moderación y las dos personas dejan de verse en Citas. */
  @Post('reports')
  @AllowRemoved()
  @Throttle(REPORT_THROTTLE)
  async report(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingReportSchema) body: DatingReport,
  ): Promise<{ id: string }> {
    const { id, filed } = await this.citas.safety.report(me.accountId, body);
    // Nadie al otro lado: no se abre ningún caso contra una cuenta que no está en Citas (SEG-65).
    if (!filed) return { id };
    const target = {
      origin: 'citas',
      target: 'perfil',
      targetId: body.targetId,
      accountId: body.targetId,
    } as const;
    // El detalle se usa para la revisión automática y no se guarda: el pilar lo tiene cifrado.
    await this.reports.report(
      reportFrom(me.accountId, target, FROM_DATING_REASON[body.reason], id, body.details),
    );
    return { id };
  }
}

import {
  FROM_DATING_REASON,
  DatingReportSchema,
  LikeRequestSchema,
  LocationUpdateSchema,
  PassRequestSchema,
  type DatingReport,
  type Discover,
  type EndedMatches,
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
import { LaterFields } from '../http/later-fields';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowUnverified, WhilePaused } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { datingProfile, ReportForwarder, reportFrom } from '../moderation/forwarder';
import { AllowRemoved } from './removed.guard';
import { CitasEndpoints, CitasRoutes } from './routes';
import { CITAS } from './tokens';

const READ_THROTTLE = perHour(600);
/** De 20 en 20 perfiles: de sobra para mirar, y poco para llevarse una ciudad entera. */
const DISCOVER_THROTTLE = perHour(200);
const SWIPE_THROTTLE = perHour(600);
/** Pocos cambios: con muchos, las distancias de Descubrir servirían para seguir a alguien. */
const LOCATION_THROTTLE = perHour(12);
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
  @LaterFields('superlike', 'liked', 'far')
  discover(@CurrentPrincipal() me: Principal): Promise<Discover> {
    return this.citas.discovery.discover(me.accountId);
  }

  @Post('likes')
  @HttpCode(200)
  @Throttle(SWIPE_THROTTLE)
  async like(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LikeRequestSchema) body: LikeRequest,
  ): Promise<LikeResult> {
    const result = await this.citas.likes.like(me.accountId, body);
    const { comment } = body;
    if (comment && (await this.reports.screen(datingProfile(me.accountId), comment)))
      await this.citas.flag(me.accountId, 'like', comment);
    return result;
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
  @LaterFields('myItem', 'myComment')
  @Throttle(READ_THROTTLE)
  async matches(@CurrentPrincipal() me: Principal): Promise<Matches> {
    await this.citas.profiles.seen(me.accountId);
    return this.citas.matches.list(me.accountId);
  }

  /** Con quién hay match, para saber qué chats de Citas siguen abiertos. */
  @Get('matches/ids')
  @AllowRemoved()
  // A quien pierde la verificación también se le dice qué chats quedan parados.
  @AllowUnverified()
  @LaterFields('suspended')
  @Throttle(READ_THROTTLE)
  matchIds(@CurrentPrincipal() me: Principal): Promise<MatchIds> {
    return this.citas.matches.ids(me.accountId);
  }

  /** Con quién hubo match hace poco, para poder denunciar a quien ya no se ve. */
  @Get('matches/ended')
  @AllowUnverified()
  @Throttle(READ_THROTTLE)
  endedMatches(@CurrentPrincipal() me: Principal): Promise<EndedMatches> {
    return this.citas.matches.ended(me.accountId);
  }

  @Get('matches/:accountId')
  @LaterFields('myItem', 'myComment')
  @Throttle(READ_THROTTLE)
  async match(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<Match> {
    await this.citas.profiles.seen(me.accountId);
    return this.citas.matches.one(me.accountId, accountId);
  }

  /** Deshacer el match: los dos dejan de verse y el chat de Citas se borra en los dos móviles. */
  @Delete('matches/:accountId')
  @AllowUnverified()
  @WhilePaused()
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
  @AllowUnverified()
  @WhilePaused()
  @Throttle(REPORT_THROTTLE)
  async report(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingReportSchema) body: DatingReport,
  ): Promise<{ id: string }> {
    const { id, filed } = await this.citas.safety.report(me.accountId, body);
    // Nadie al otro lado: no se abre ningún caso contra una cuenta que no está en Citas (SEG-65).
    if (!filed) return { id };
    // El detalle se usa para la revisión automática y no se guarda: el pilar lo tiene cifrado.
    await this.reports.report(
      reportFrom(
        me.accountId,
        datingProfile(filed),
        FROM_DATING_REASON[body.reason],
        id,
        body.details,
      ),
    );
    return { id };
  }
}

import {
  LikeRequestSchema,
  LocationUpdateSchema,
  PassRequestSchema,
  type Discover,
  type LikeRequest,
  type LikeResult,
  type LocationUpdate,
  type Matches,
  type PassRequest,
} from '@lumen/contracts';
import type { Citas } from '@lumen/citas';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { CitasRoutes } from './routes';
import { CITAS } from './tokens';

const DISCOVER_THROTTLE = perHour(600);
const SWIPE_THROTTLE = perHour(600);
const LOCATION_THROTTLE = perHour(60);

/** Descubrir, likes con comentario, like destacado, pasar y matches (CIT-05 a CIT-07, CIT-10, CIT-38). */
@CitasRoutes()
export class CitasDiscoveryController {
  constructor(@Inject(CITAS) private readonly citas: Citas) {}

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

  /** Ubicación del móvil: se guarda redondeada a unos 1 km. */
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

  /** Deshacer el match: los dos dejan de verse y el chat de Citas se borra en los dos móviles. */
  @Delete('matches/:accountId')
  @HttpCode(204)
  @Throttle(SWIPE_THROTTLE)
  async unmatch(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<void> {
    await this.citas.matches.unmatch(me.accountId, accountId);
  }
}

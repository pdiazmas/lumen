import {
  LimitRequestSchema,
  RestrictRequestSchema,
  SafetySettingsSchema,
  SocialReportSchema,
  type RestrictRequest,
  type LimitRequest,
  type RestrictedList,
  type SafetyOverview,
  type SafetySettings,
  type SocialReport,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { IdParam, perHour } from '../http/routes';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';

const SETTINGS_THROTTLE = perHour(100);
const REPORT_THROTTLE = perHour(30);

/** Controles de seguridad, restringir y denuncias (SOC-24, SOC-36). */
@SocialRoutes()
export class SocialSafetyController {
  constructor(@Inject(SOCIAL) private readonly social: Social) {}

  @Get('safety')
  overview(@CurrentPrincipal() me: Principal): Promise<SafetyOverview> {
    return this.social.safety.overview(me.accountId);
  }

  @Put('safety')
  @Throttle(SETTINGS_THROTTLE)
  update(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SafetySettingsSchema) body: SafetySettings,
  ): Promise<SafetyOverview> {
    return this.social.safety.update(me.accountId, body);
  }

  @Put('safety/limit')
  @Throttle(SETTINGS_THROTTLE)
  limit(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LimitRequestSchema) body: LimitRequest,
  ): Promise<SafetyOverview> {
    return this.social.safety.limit(me.accountId, body.days);
  }

  @Get('restricted')
  restricted(@CurrentPrincipal() me: Principal): Promise<RestrictedList> {
    return this.social.safety.restrictedList(me.accountId);
  }

  @Post('restricted')
  @Throttle(SETTINGS_THROTTLE)
  @HttpCode(204)
  restrict(
    @CurrentPrincipal() me: Principal,
    @ZodBody(RestrictRequestSchema) body: RestrictRequest,
  ): Promise<void> {
    return this.social.safety.restrict(me.accountId, body.accountId, true);
  }

  @Delete('restricted/:accountId')
  @HttpCode(204)
  unrestrict(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<void> {
    return this.social.safety.restrict(me.accountId, accountId, false);
  }

  @Post('reports')
  @Throttle(REPORT_THROTTLE)
  async report(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SocialReportSchema) body: SocialReport,
  ): Promise<{ id: string }> {
    return { id: await this.social.safety.report(me.accountId, body) };
  }
}

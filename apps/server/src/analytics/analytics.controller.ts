import {
  AnalyticsBatchSchema,
  CrashReportSchema,
  type AnalyticsBatch,
  type CrashReport,
} from '@lumen/contracts';
import type { Analytics } from '@lumen/analytics';
import type { Identity } from '@lumen/identity';
import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { perHour } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { ANALYTICS } from './tokens';

/**
 * Eventos de uso (TRV-12). Solo se cuentan con el consentimiento de analítica (NUC-23); sin él se
 * descartan. Se suman por día sin guardar la cuenta.
 */
@Controller('v1/events')
export class AnalyticsController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(ANALYTICS) private readonly analytics: Analytics,
  ) {}

  @Post()
  @HttpCode(204)
  @Throttle(perHour(120))
  async record(
    @CurrentPrincipal() me: Principal,
    @ZodBody(AnalyticsBatchSchema) body: AnalyticsBatch,
  ): Promise<void> {
    if (await this.identity.consents.isGranted(me.accountId, 'analytics'))
      await this.analytics.record(body.events);
  }

  /** Un fallo de la app: qué pantalla y en qué punto del código, sin el mensaje ni la cuenta. */
  @Post('crash')
  @HttpCode(204)
  @Throttle(perHour(20))
  async crash(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CrashReportSchema) body: CrashReport,
  ): Promise<void> {
    if (await this.identity.consents.isGranted(me.accountId, 'analytics'))
      await this.analytics.crash(body);
  }
}

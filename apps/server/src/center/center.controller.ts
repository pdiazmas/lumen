import type { CenterSource, Home, Notices, Pillar } from '@lumen/contracts';
import { createCenter } from '@lumen/center';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import { Controller, Get, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { perHour } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { CurrentPrincipal, type Principal } from '../security/auth';

/** Fuente del centro y el pilar al que pertenece (null para el Núcleo, que siempre está). */
export interface PillarSource {
  pillar: Pillar | null;
  source: CenterSource;
}
export const CENTER_SOURCES = Symbol('CENTER_SOURCES');

const READ_THROTTLE = perHour(1200);

/**
 * Inicio unificado y centro de avisos (TRV-02, TRV-04). Solo cuentan los pilares encendidos para
 * quien pide (TRV-18): un pilar apagado no aporta avisos ni sale en Inicio.
 */
@Controller('v1')
export class CenterController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(CENTER_SOURCES) private readonly sources: PillarSource[],
    private readonly flags: FlagService,
  ) {}

  private center(city: string | undefined) {
    const context = city ? { city } : {};
    const { notificationPrefs } = this.identity;
    return createCenter({
      sources: this.sources
        .filter((s) => s.pillar === null || this.flags.isPillarEnabled(s.pillar, context))
        .map((s) => s.source),
      seen: notificationPrefs,
      topics: async (accountId) => (await notificationPrefs.get(accountId)).topics,
      // Los avisos llevan la hora de cada pilar: se comparan con el reloj del servidor.
      clock: { now: () => new Date() },
    });
  }

  @Get('home')
  @Throttle(READ_THROTTLE)
  home(@CurrentPrincipal() me: Principal, @Headers('x-lumen-city') city?: string): Promise<Home> {
    return this.center(city).home(me);
  }

  @Get('notices')
  @Throttle(READ_THROTTLE)
  notices(
    @CurrentPrincipal() me: Principal,
    @Headers('x-lumen-city') city?: string,
  ): Promise<Notices> {
    return this.center(city).notices(me);
  }

  @Post('notices/seen')
  @HttpCode(204)
  @Throttle(READ_THROTTLE)
  async seen(@CurrentPrincipal() me: Principal): Promise<void> {
    await this.center(undefined).markSeen(me.accountId);
  }
}

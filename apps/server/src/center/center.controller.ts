import {
  noticeForOldApp,
  NoticesQuerySchema,
  NoticesSeenSchema,
  type CenterSource,
  type Home,
  type Notices,
  type NoticesQuery,
  type NoticesSeen,
  type Pillar,
} from '@lumen/contracts';
import { createCenter, markSeen } from '@lumen/center';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import { Controller, Get, Headers, HttpCode, Inject, Logger, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LaterFields } from '../http/later-fields';
import { perHour } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { ADULT_PILLARS } from '../security/adult.guard';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody, ZodQuery } from '../security/validation';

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
  private readonly logger = new Logger('center');

  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(CENTER_SOURCES) private readonly sources: PillarSource[],
    private readonly flags: FlagService,
  ) {}

  /**
   * Sin la edad verificada, Banco, Citas y Trabajo tampoco asoman en Inicio ni en los avisos
   * (NUC-06): el guard de sus rutas no cubre lo que el Núcleo compone con sus datos.
   */
  private async center(city: string | undefined, accountId: string) {
    const context = city ? { city } : {};
    const { notificationPrefs } = this.identity;
    const [profile] = await this.identity.directory.profiles([accountId]);
    const allowed = (pillar: Pillar) =>
      this.flags.isPillarEnabled(pillar, context) &&
      (profile?.verified === true || !ADULT_PILLARS.has(pillar));
    return createCenter({
      sources: this.sources
        .filter((s) => s.pillar === null || allowed(s.pillar))
        .map((s) => s.source),
      seen: notificationPrefs,
      topics: async (accountId) => (await notificationPrefs.get(accountId)).topics,
      onFailure: (topic, error) =>
        this.logger.warn({ topic, error: error instanceof Error ? error.name : 'unknown' }),
    });
  }

  @Get('home')
  @LaterFields('failed')
  @Throttle(READ_THROTTLE)
  async home(
    @CurrentPrincipal() me: Principal,
    @Headers('x-lumen-city') city?: string,
  ): Promise<Home> {
    return (await this.center(city, me.accountId)).home(me);
  }

  @Get('notices')
  @Throttle(READ_THROTTLE)
  async notices(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(NoticesQuerySchema) { tolerant }: NoticesQuery,
    @Headers('x-lumen-city') city?: string,
  ): Promise<Notices> {
    const center = await this.center(city, me.accountId);
    if (tolerant) return center.notices(me);
    const { notices, unread } = await center.notices(me, noticeForOldApp);
    return { notices, unread };
  }

  @Post('notices/seen')
  @HttpCode(204)
  @Throttle(READ_THROTTLE)
  async seen(
    @CurrentPrincipal() me: Principal,
    @ZodBody(NoticesSeenSchema.optional()) body?: NoticesSeen,
  ): Promise<void> {
    const until = body?.until ? new Date(body.until) : undefined;
    // Los avisos llevan la hora de cada pilar: se comparan con el reloj del servidor.
    await markSeen(this.identity.notificationPrefs, me.accountId, new Date(), until);
  }
}

import type { Comida } from '@lumen/comida';
import {
  AuditQuerySchema,
  type AuditQuery,
  PILLARS,
  PausablePillarSchema,
  PillarPauseSchema,
  QUEUE_TARGET_MINUTES,
  type AnalyticsCount,
  LumenError,
  type AuditPage,
  type Pillar,
  type PillarPause,
  type PillarStatus,
  type QueueStats,
  type ServiceStatus,
} from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import type { Analytics } from '@lumen/analytics';
import type { Support } from '@lumen/support';
import type { Tienda } from '@lumen/tienda';
import { Get, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { ANALYTICS } from '../analytics/tokens';
import { APP_CONFIG, type AppConfig } from '../config';
import { COMIDA } from '../comida/tokens';
import { IDENTITY } from '../identity/tokens';
import { MODERATION, STAFF, SUPPORT } from '../moderation/tokens';
import { databaseSizes } from '../database';
import { applyPauses } from '../flags/pauses';
import { messageOutcomes, taskOutcomes } from '../observability/outcomes';
import { VERSION } from '../observability/version';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { TIENDA } from '../tienda/tokens';
import { AdminAccess } from './access';
import { AdminRoutes, CurrentStaff, RequiresStaff } from './staff.guard';

const minutesSince = (date: Date | string | null, now: number) =>
  date === null ? null : Math.max(0, Math.round((now - new Date(date).getTime()) / 60_000));

/** Resumen de colas, registro de accesos y estado de los pilares (d-adm-resumen, d-adm-fases). */
@AdminRoutes('platform')
export class AdminPlatformController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(STAFF) private readonly staff: Staff,
    private readonly access: AdminAccess,
    private readonly flags: FlagService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(SUPPORT) private readonly support?: Support,
    @Optional() @Inject(ANALYTICS) private readonly analytics?: Analytics,
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(TIENDA) private readonly tienda?: Tienda,
  ) {}

  /** Uso de los últimos 7 días, en recuentos anónimos (TRV-12). Cualquier rol. */
  @Get('usage')
  @RequiresStaff(null)
  usage(): Promise<AnalyticsCount[]> {
    return this.analytics?.counts(7) ?? Promise.resolve([]);
  }

  @Get('summary')
  async summary(): Promise<QueueStats[]> {
    const now = Date.now();
    const [kyc, cases, support, claims, disputes] = await Promise.all([
      this.identity.staff.kycStats(),
      this.moderation.cases.stats(),
      this.support?.cases.stats(),
      // Las incidencias de pedidos las resuelve la misma cola.
      this.comida?.claims.list('soporte') ?? [],
      this.tienda?.orders.disputeStats(),
    ]);
    const waiting = [
      support?.oldestMinutes,
      ...claims.map((claim) => minutesSince(claim.createdAt, now)),
      minutesSince(disputes?.oldest ?? null, now),
    ].filter((minutes) => typeof minutes === 'number');
    const stat = (
      queue: QueueStats['queue'],
      pending: number,
      oldest: Date | string | null,
      available = true,
    ): QueueStats => ({
      queue,
      pending,
      oldestMinutes: minutesSince(oldest, now),
      targetMinutes: QUEUE_TARGET_MINUTES[queue],
      available,
    });
    return [
      stat('kyc', kyc.pending, kyc.oldest),
      stat('moderation', cases.pending, cases.oldest),
      // Fraude llega con Banco: la cola aún no existe.
      stat('fraud', 0, null, false),
      {
        queue: 'support',
        pending: (support?.pending ?? 0) + claims.length + (disputes?.pending ?? 0),
        oldestMinutes: waiting.length > 0 ? Math.max(...waiting) : null,
        targetMinutes: QUEUE_TARGET_MINUTES.support,
        available: support !== undefined,
      },
    ];
  }

  /** Bases, tareas y envíos, por dentro: `health` contesta bien aunque nada de esto vaya (VIG-01). */
  @Get('status')
  @RequiresStaff('platform')
  async status(): Promise<ServiceStatus> {
    return {
      version: VERSION,
      startedAt: new Date(Date.now() - process.uptime() * 1_000).toISOString(),
      databases: await databaseSizes(),
      databaseLimit: this.config.databaseLimit,
      tasks: taskOutcomes.list(),
      messages: messageOutcomes.list(),
      crashes: (await this.analytics?.crashCounts(7)) ?? [],
    };
  }

  @Get('audit')
  @RequiresStaff('audit')
  async audit(
    @CurrentStaff() me: StaffPrincipal,
    @ZodQuery(AuditQuerySchema) q: AuditQuery,
  ): Promise<AuditPage> {
    // Quien lo mira también queda; al pasar de página no se repite.
    if (!q.before) await this.access.record(me, 'Registro de accesos', null);
    return this.staff.audit.page(q);
  }

  @Get('pillars')
  async pillars(): Promise<PillarStatus[]> {
    const paused = await this.staff.pauses.current();
    return PILLARS.map((pillar) => ({
      pillar,
      compiled: this.flags.isCompiled(pillar),
      paused: paused.get(pillar) ?? null,
    }));
  }

  /**
   * Corta un pilar ante una incidencia, sin desplegar (D-184). Encender uno que no está compilado
   * sigue siendo cosa de la configuración, con dos aprobaciones (D-98).
   */
  @Post('pillars/:pillar/pause')
  @RequiresStaff('platform')
  @HttpCode(204)
  async pause(
    @CurrentStaff() me: StaffPrincipal,
    @Param('pillar', new ZodPipe(PausablePillarSchema)) pillar: Pillar,
    @ZodBody(PillarPauseSchema) { reason }: PillarPause,
  ): Promise<void> {
    if (!this.flags.isCompiled(pillar)) throw new LumenError('CONFLICT');
    await this.staff.pauses.pause(me, pillar, reason);
    await applyPauses(this.flags, this.staff);
  }

  @Post('pillars/:pillar/resume')
  @RequiresStaff('platform')
  @HttpCode(204)
  async resume(
    @CurrentStaff() me: StaffPrincipal,
    @Param('pillar', new ZodPipe(PausablePillarSchema)) pillar: Pillar,
  ): Promise<void> {
    await this.staff.pauses.resume(me, pillar);
    await applyPauses(this.flags, this.staff);
  }
}

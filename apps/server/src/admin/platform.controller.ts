import {
  QUEUE_TARGET_MINUTES,
  type AnalyticsCount,
  type AuditPage,
  type Pillar,
  type QueueStats,
} from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import type { Identity } from '@lumen/identity';
import type { Moderation } from '@lumen/moderation';
import type { Staff } from '@lumen/staff';
import type { Analytics } from '@lumen/analytics';
import type { Support } from '@lumen/support';
import { Get, Inject, Optional } from '@nestjs/common';
import { z } from 'zod';
import { ANALYTICS } from '../analytics/tokens';
import { IDENTITY } from '../identity/tokens';
import { MODERATION, STAFF, SUPPORT } from '../moderation/tokens';
import { ZodQuery } from '../security/validation';
import { AdminRoutes, RequiresStaff } from './staff.guard';

const AuditQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(90).default(7),
    accountId: z.uuid().optional(),
  })
  .strict();

const minutesSince = (date: Date | string | null, now: number) =>
  date === null ? null : Math.max(0, Math.round((now - new Date(date).getTime()) / 60_000));

/** Resumen de colas, registro de accesos y estado de los pilares (d-adm-resumen, d-adm-fases). */
@AdminRoutes('platform')
export class AdminPlatformController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(MODERATION) private readonly moderation: Moderation,
    @Inject(STAFF) private readonly staff: Staff,
    private readonly flags: FlagService,
    @Optional() @Inject(SUPPORT) private readonly support?: Support,
    @Optional() @Inject(ANALYTICS) private readonly analytics?: Analytics,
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
    const kyc = await this.identity.staff.kycQueue();
    const cases = await this.moderation.cases.stats();
    const support = await this.support?.cases.stats();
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
      stat('kyc', kyc.length, kyc[0]?.createdAt ?? null),
      stat('moderation', cases.pending, cases.oldest),
      // Fraude llega con Banco: la cola aún no existe.
      stat('fraud', 0, null, false),
      {
        queue: 'support',
        pending: support?.pending ?? 0,
        oldestMinutes: support?.oldestMinutes ?? null,
        targetMinutes: QUEUE_TARGET_MINUTES.support,
        available: support !== undefined,
      },
    ];
  }

  @Get('audit')
  @RequiresStaff('audit')
  audit(@ZodQuery(AuditQuery) q: z.infer<typeof AuditQuery>): Promise<AuditPage> {
    return this.staff.audit.page(q.days, q.accountId);
  }

  /** Solo lectura: encender un pilar se hace en la configuración, con dos aprobaciones (D-98). */
  @Get('pillars')
  pillars(): { enabled: Pillar[] } {
    return { enabled: this.flags.enabledPillars() };
  }
}

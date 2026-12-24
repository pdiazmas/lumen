import {
  JOB_ALERTS_MAX,
  LumenError,
  type JobAlert,
  type JobCard,
  type JobQuery,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq } from 'drizzle-orm';
import { exclusively, type TrabajoContext } from './context';
import type { JobService } from './jobs';
import { alerts } from './schema';

/** Alertas de empleo: búsquedas guardadas que cuentan las ofertas nuevas (TRA-13). */
export class AlertService {
  constructor(
    private readonly ctx: TrabajoContext,
    private readonly jobs: JobService,
  ) {}

  private rows(ownerId: string) {
    return this.ctx.db
      .select()
      .from(alerts)
      .where(eq(alerts.ownerId, ownerId))
      .orderBy(asc(alerts.id));
  }

  async list(ownerId: string): Promise<JobAlert[]> {
    const rows = await this.rows(ownerId);
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        query: row.query,
        fresh: await this.jobs.freshCount(row.query, row.seenAt),
      })),
    );
  }

  async add(ownerId: string, query: JobQuery): Promise<JobAlert> {
    const id = uuidv7();
    await exclusively(this.ctx, `alerts:${ownerId}`, async (tx) => {
      const [saved] = await tx
        .select({ total: count() })
        .from(alerts)
        .where(eq(alerts.ownerId, ownerId));
      if (saved!.total >= JOB_ALERTS_MAX) throw new LumenError('LIMIT_REACHED');
      await tx.insert(alerts).values({ id, ownerId, query, seenAt: this.ctx.clock.now() });
    });
    return { id, query, fresh: 0 };
  }

  /** Abre la alerta: devuelve sus ofertas y pone el contador de nuevas a cero. */
  async open(ownerId: string, id: string): Promise<JobCard[]> {
    const [row] = await this.ctx.db
      .select()
      .from(alerts)
      .where(and(eq(alerts.id, id), eq(alerts.ownerId, ownerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    await this.ctx.db.update(alerts).set({ seenAt: this.ctx.clock.now() }).where(eq(alerts.id, id));
    return this.jobs.search(ownerId, row.query);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    await this.ctx.db.delete(alerts).where(and(eq(alerts.id, id), eq(alerts.ownerId, ownerId)));
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(alerts).where(eq(alerts.ownerId, ownerId));
  }
}

import {
  JOB_ALERTS_MAX,
  LumenError,
  type JobAlert,
  type JobList,
  type JobQuery,
  workDay,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq } from 'drizzle-orm';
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
        fresh: await this.jobs.freshCount(ownerId, row.query, row.seenAt),
      })),
    );
  }

  async add(ownerId: string, query: JobQuery): Promise<JobAlert> {
    const seenAt = this.ctx.clock.now();
    const today = workDay(seenAt);
    // De un día que ya pasó no va a salir ninguna oferta.
    if (query.shiftDate && query.shiftDate < today) throw new LumenError('VALIDATION_FAILED');
    const row = await exclusively(this.ctx, `alerts:${ownerId}`, async (tx) => {
      const saved = await tx
        .select({
          id: alerts.id,
          seenAt: alerts.seenAt,
          query: alerts.query,
          same: eq(alerts.query, query),
        })
        .from(alerts)
        .where(eq(alerts.ownerId, ownerId));
      // La misma búsqueda no se guarda dos veces: contaría las mismas ofertas en dos alertas.
      const twin = saved.find((alert) => alert.same);
      if (twin) return twin;
      const live = saved.filter((alert) => !((alert.query.shiftDate ?? today) < today));
      if (live.length >= JOB_ALERTS_MAX) throw new LumenError('LIMIT_REACHED');
      const created = { id: uuidv7(), seenAt };
      await tx.insert(alerts).values({ ...created, ownerId, query });
      return created;
    });
    return { id: row.id, query, fresh: await this.jobs.freshCount(ownerId, query, row.seenAt) };
  }

  /** Abre la alerta: devuelve sus ofertas, por páginas, y pone el contador de nuevas a cero. */
  async open(ownerId: string, id: string): Promise<JobList> {
    const [row] = await this.ctx.db
      .select()
      .from(alerts)
      .where(and(eq(alerts.id, id), eq(alerts.ownerId, ownerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    await this.ctx.db.update(alerts).set({ seenAt: this.ctx.clock.now() }).where(eq(alerts.id, id));
    return this.jobs.search(ownerId, { ...row.query, order: 'recientes' });
  }

  async remove(ownerId: string, id: string): Promise<void> {
    await this.ctx.db.delete(alerts).where(and(eq(alerts.id, id), eq(alerts.ownerId, ownerId)));
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(alerts).where(eq(alerts.ownerId, ownerId));
  }
}

import type { AnalyticsCount, AnalyticsEvent } from '@lumen/contracts';
import { asc, desc, gte, lt, sql } from 'drizzle-orm';
import type { AnalyticsContext } from './context';
import { dailyCounts } from './schema';

const day = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (now: Date, days: number) => day(new Date(now.getTime() - days * 86_400_000));

/** Los recuentos se guardan 13 meses para comparar un año con el anterior (SEC-32). */
export const ANALYTICS_RETENTION_DAYS = 400;

/**
 * Analítica de producto (TRV-12). Solo suma eventos por día: no guarda quién, desde qué
 * dispositivo ni a qué hora. Quien llama comprueba antes el consentimiento de analítica.
 */
export class AnalyticsService {
  constructor(private readonly ctx: AnalyticsContext) {}

  async record(events: AnalyticsEvent[]): Promise<void> {
    const today = day(this.ctx.clock.now());
    const grouped = new Map<
      string,
      { name: AnalyticsEvent['name']; area: AnalyticsEvent['area']; to: string; count: number }
    >();
    for (const e of events) {
      const to = e.name === 'recorrido.cruzado' ? (e.to ?? '') : '';
      const key = `${e.name}|${e.area}|${to}`;
      const entry = grouped.get(key) ?? { name: e.name, area: e.area, to, count: 0 };
      entry.count++;
      grouped.set(key, entry);
    }
    if (!grouped.size) return;
    await this.ctx.db
      .insert(dailyCounts)
      .values(
        // Siempre en el mismo orden: dos envíos a la vez se esperan en vez de bloquearse entre sí.
        [...grouped.entries()]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([, g]) => ({
            ...g,
            to: g.to as AnalyticsEvent['area'] | '',
            day: today,
          })),
      )
      .onConflictDoUpdate({
        target: [dailyCounts.day, dailyCounts.name, dailyCounts.area, dailyCounts.to],
        set: { count: sql`${dailyCounts.count} + excluded.count` },
      });
  }

  /** Recuentos de los últimos días, del más reciente al más antiguo. */
  async counts(days: number): Promise<AnalyticsCount[]> {
    const since = daysAgo(this.ctx.clock.now(), days - 1);
    const rows = await this.ctx.db
      .select()
      .from(dailyCounts)
      .where(gte(dailyCounts.day, since))
      .orderBy(desc(dailyCounts.day), desc(dailyCounts.count), asc(dailyCounts.name));
    return rows.map((r) => ({ ...r, to: r.to || null }));
  }

  /** Borra los días que han pasado su plazo. */
  async purgeExpired(): Promise<void> {
    const oldest = daysAgo(this.ctx.clock.now(), ANALYTICS_RETENTION_DAYS);
    await this.ctx.db.delete(dailyCounts).where(lt(dailyCounts.day, oldest));
  }
}

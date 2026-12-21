import type { AnalyticsCount, AnalyticsEvent } from '@lumen/contracts';
import { desc, gte, sql } from 'drizzle-orm';
import type { AnalyticsContext } from './context';
import { dailyCounts } from './schema';

const day = (date: Date) => date.toISOString().slice(0, 10);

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
        [...grouped.values()].map((g) => ({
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
    const since = day(new Date(this.ctx.clock.now().getTime() - (days - 1) * 86_400_000));
    const rows = await this.ctx.db
      .select()
      .from(dailyCounts)
      .where(gte(dailyCounts.day, since))
      .orderBy(desc(dailyCounts.day), desc(dailyCounts.count));
    return rows.map((r) => ({ ...r, to: r.to || null }));
  }
}

import type { AnalyticsCount, AnalyticsEvent, CrashCount, CrashReport } from '@lumen/contracts';
import { and, asc, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { AnalyticsContext } from './context';
import { createHash } from 'node:crypto';
import { crashes, dailyCounts } from './schema';

const day = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (now: Date, days: number) => day(new Date(now.getTime() - days * 86_400_000));

/** Los recuentos se guardan 13 meses para comparar un año con el anterior (SEC-32). */
export const ANALYTICS_RETENTION_DAYS = 400;
/** Un fallo de hace tres meses es de una versión que ya no lleva casi nadie. */
export const CRASH_RETENTION_DAYS = 90;
/** Fallos distintos que caben en un día: inventarlos no puede llenar la base. */
export const CRASHES_PER_DAY = 200;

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

  /** Apunta un fallo de la app. Quien llama comprueba antes el consentimiento. */
  async crash(report: CrashReport): Promise<void> {
    const today = day(this.ctx.clock.now());
    const { kind, screen, fatal, platform, contract, frames } = report;
    const digest = createHash('sha256')
      .update(JSON.stringify([kind, screen, fatal, platform, contract, frames]))
      .digest('hex');
    const repeated = await this.ctx.db
      .update(crashes)
      .set({ count: sql`${crashes.count} + 1` })
      .where(and(eq(crashes.day, today), eq(crashes.digest, digest)))
      .returning({ digest: crashes.digest });
    if (repeated.length) return;
    const [known] = await this.ctx.db
      .select({ value: count() })
      .from(crashes)
      .where(eq(crashes.day, today));
    if ((known?.value ?? 0) >= CRASHES_PER_DAY) return;
    await this.ctx.db
      .insert(crashes)
      .values({ ...report, day: today, digest, count: 1 })
      .onConflictDoUpdate({
        target: [crashes.day, crashes.digest],
        set: { count: sql`${crashes.count} + 1` },
      });
  }

  /** Fallos de los últimos días: primero los de hoy y, de ellos, los que más se repiten. */
  async crashCounts(days: number): Promise<CrashCount[]> {
    const rows = await this.ctx.db
      .select()
      .from(crashes)
      .where(gte(crashes.day, daysAgo(this.ctx.clock.now(), days - 1)))
      .orderBy(desc(crashes.day), desc(crashes.count), asc(crashes.digest));
    return rows.map(({ digest: _, ...row }) => row);
  }

  /** Borra los días que han pasado su plazo. */
  async purgeExpired(): Promise<void> {
    const oldest = daysAgo(this.ctx.clock.now(), ANALYTICS_RETENTION_DAYS);
    await this.ctx.db.delete(dailyCounts).where(lt(dailyCounts.day, oldest));
    const lastCrash = daysAgo(this.ctx.clock.now(), CRASH_RETENTION_DAYS);
    await this.ctx.db.delete(crashes).where(lt(crashes.day, lastCrash));
  }
}

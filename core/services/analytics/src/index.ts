import { AnalyticsService } from './analytics';
import type { AnalyticsContext } from './context';

export * from './context';
export * as analyticsSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `analytics`. */
export const ANALYTICS_MIGRATIONS = `${__dirname}/../drizzle`;

export const createAnalytics = (ctx: AnalyticsContext) => new AnalyticsService(ctx);
export type Analytics = AnalyticsService;

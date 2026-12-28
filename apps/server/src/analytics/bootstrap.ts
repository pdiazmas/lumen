import {
  ANALYTICS_MIGRATIONS,
  analyticsSchema,
  createAnalytics,
  type Analytics,
} from '@lumen/analytics';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** Analítica de producto (TRV-12), si está configurada. */
export async function bootstrapAnalytics(config: AppConfig): Promise<{ analytics?: Analytics }> {
  if (!config.analytics) return {};
  const { db } = await openDatabase(
    config.analytics.databaseUrl,
    analyticsSchema,
    ANALYTICS_MIGRATIONS,
  );
  return {
    analytics: createAnalytics({
      db,
      clock: { now: () => new Date() },
    }),
  };
}

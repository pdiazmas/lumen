import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type AnalyticsDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

export interface AnalyticsContext {
  db: AnalyticsDb;
  clock: Clock;
}

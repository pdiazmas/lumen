import type { AnalyticsArea, AnalyticsEventName } from '@lumen/contracts';
import { date, integer, pgSchema, primaryKey, text } from 'drizzle-orm/pg-core';

/** Esquema de analítica: solo recuentos diarios, sin cuentas, dispositivos ni horas. */
export const analytics = pgSchema('analytics');

export const dailyCounts = analytics.table(
  'daily_counts',
  {
    day: date('day', { mode: 'string' }).notNull(),
    name: text('name').$type<AnalyticsEventName>().notNull(),
    area: text('area').$type<AnalyticsArea>().notNull(),
    /** Destino de un recorrido cruzado; cadena vacía en los demás eventos. */
    to: text('to').$type<AnalyticsArea | ''>().notNull().default(''),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.name, t.area, t.to] })],
);

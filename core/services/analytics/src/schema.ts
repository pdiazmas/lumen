import type { AnalyticsArea, AnalyticsEventName, CrashReport } from '@lumen/contracts';
import { boolean, date, integer, jsonb, pgSchema, primaryKey, text } from 'drizzle-orm/pg-core';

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

/** Fallos de la app, sumados por día: ni cuenta, ni hora, ni el mensaje del error. */
export const crashes = analytics.table(
  'crashes',
  {
    day: date('day', { mode: 'string' }).notNull(),
    /** Huella de todo lo demás: los iguales se suman. */
    digest: text('digest').notNull(),
    kind: text('kind').notNull(),
    screen: text('screen').notNull(),
    fatal: boolean('fatal').notNull(),
    platform: text('platform').$type<CrashReport['platform']>().notNull(),
    contract: integer('contract').notNull(),
    frames: jsonb('frames').$type<string[]>().notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.digest] })],
);

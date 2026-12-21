import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type SupportDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

export interface SupportContext {
  db: SupportDb;
  clock: Clock;
}

/** Quien contesta del equipo: solo su nombre de pila llega a la persona. */
export interface SupportAgent {
  id: string;
  name: string;
}

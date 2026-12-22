import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type TrabajoDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

/** Lo único que Trabajo necesita de la identidad: saber si la persona es adulta verificada. */
export interface IdentityPort {
  isVerified(accountId: string): Promise<boolean>;
}

export interface TrabajoContext {
  db: TrabajoDb;
  identity: IdentityPort;
  clock: Clock;
}

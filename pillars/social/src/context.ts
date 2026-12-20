import type { PublicProfile } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type SocialDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Lo que Social necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** Perfiles públicos de cuentas activas; las demás no se devuelven. */
  profiles(ids: string[]): Promise<PublicProfile[]>;
  /** Cuenta activa por @usuario. */
  byUsername(username: string): Promise<PublicProfile | null>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cambia el nombre visible de la cuenta. */
  setDisplayName(accountId: string, displayName: string | null): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface SocialContext {
  db: SocialDb;
  identity: IdentityPort;
  clock: Clock;
}

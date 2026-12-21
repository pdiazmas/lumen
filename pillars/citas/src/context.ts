import type { BlobStore, PublicProfile } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { CitasKeys } from './sealing';
import * as schema from './schema';

export type CitasDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Lo que Citas necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** Perfiles públicos de cuentas activas, con su insignia de verificado; las demás no se devuelven. */
  profiles(ids: string[]): Promise<PublicProfile[]>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cuentas con bloqueo en cualquier sentido, para quitarlas de las listas. */
  blockedIds(accountId: string): Promise<string[]>;
  /** Cuentas activas con alguno de estos teléfonos (formato internacional). */
  accountsByPhones(phones: string[]): Promise<string[]>;
}

export interface Clock {
  now(): Date;
}

export interface CitasContext {
  db: CitasDb;
  identity: IdentityPort;
  blobs: BlobStore;
  clock: Clock;
  keys: CitasKeys;
}

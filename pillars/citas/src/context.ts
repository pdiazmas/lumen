import type { BlobStore, PlusTier, PublicProfile, StoreBilling } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { CitasKeys } from './sealing';
import * as schema from './schema';

export type CitasDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Lo que Citas necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /**
   * Perfiles públicos de cuentas activas, con su insignia de verificado; las demás no se devuelven. La
   * de `viewerId`, si se da, sale siempre: una medida la esconde a los demás, no a sí misma.
   */
  profiles(ids: string[], viewerId?: string): Promise<PublicProfile[]>;
  /**
   * Quiénes son, aunque estén congeladas o con una medida: solo para que quien tuvo match con ellas
   * pueda denunciarlas.
   */
  anyProfiles(ids: string[]): Promise<PublicProfile[]>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cuentas con bloqueo en cualquier sentido, para quitarlas de las listas. */
  blockedIds(accountId: string): Promise<string[]>;
  /** Cuentas activas con alguno de estos teléfonos (formato internacional). */
  accountsByPhones(phones: string[]): Promise<string[]>;
  /** Huellas de los contactos de una cuenta: las mismas si se borra y vuelve con ellos. */
  contactDigests(accountIds: string[]): Promise<Map<string, string[]>>;
  /** Qué cuenta tiene ahora cada una de estas huellas. */
  accountsByDigests(digests: string[]): Promise<Map<string, string>>;
  /** Nivel de LUMEN Plus de cada cuenta que lo tiene (NUC-21). */
  plusTiers(ids: string[]): Promise<Record<string, PlusTier>>;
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
  /** Tienda del Núcleo que confirma las compras de planes; `null` si no se venden y todos tienen lo de Plus. */
  billing: StoreBilling | null;
  /** Al registro del servidor, sin datos de nadie. */
  warn?(message: string): void;
}

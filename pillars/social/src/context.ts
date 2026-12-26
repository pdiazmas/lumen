import type { BlobStore, PublicProfile } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type SocialDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type SocialTx = Parameters<Parameters<SocialDb['transaction']>[0]>[0];

/** Lo que Social necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** Perfiles públicos de cuentas activas y con el modo Social encendido; las demás no se devuelven, salvo la de quien mira. */
  profiles(ids: string[], viewerId?: string): Promise<PublicProfile[]>;
  /** Cuenta activa por @usuario. */
  byUsername(username: string, viewerId?: string): Promise<PublicProfile | null>;
  /** Falla con MODE_DISABLED si la cuenta tiene apagado el modo Social: nadie vería lo que publica. */
  assertModeOn(accountId: string): Promise<void>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cuentas activas cuyo @usuario empieza por el texto, sin bloqueos (NUC-19). */
  search(viewerId: string, query: string): Promise<PublicProfile[]>;
  /**
   * Cuentas que quien mira no debe ver en listas ni en recuentos: con bloqueo en cualquier sentido,
   * sin cuenta activa o con el modo Social apagado. La suya nunca está.
   */
  unseenIds(viewerId: string): Promise<string[]>;
  /** Cambia el nombre visible de la cuenta. */
  setDisplayName(accountId: string, displayName: string | null): Promise<void>;
}

export type { BlobStore, ByteRange } from '@lumen/contracts';

export interface Clock {
  now(): Date;
}

export interface SocialContext {
  db: SocialDb;
  identity: IdentityPort;
  blobs: BlobStore;
  clock: Clock;
  /** Ancho máximo de los vídeos, si el servidor es demasiado pequeño para 1080. */
  videoMaxWidth?: number;
}

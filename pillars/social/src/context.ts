import type { PublicProfile } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { Readable } from 'node:stream';
import * as schema from './schema';

export type SocialDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type SocialTx = Parameters<Parameters<SocialDb['transaction']>[0]>[0];

/** Lo que Social necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** Perfiles públicos de cuentas activas; las demás no se devuelven. */
  profiles(ids: string[]): Promise<PublicProfile[]>;
  /** Cuenta activa por @usuario. */
  byUsername(username: string): Promise<PublicProfile | null>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cuentas con bloqueo en cualquier sentido, para quitarlas de las listas. */
  blockedIds(accountId: string): Promise<string[]>;
  /** Cambia el nombre visible de la cuenta. */
  setDisplayName(accountId: string, displayName: string | null): Promise<void>;
}

/** Almacén de objetos (S3 portable). Social guarda fotos ya limpias de metadatos. */
export interface BlobStore {
  put(key: string, body: Readable, maxBytes: number): Promise<number>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface SocialContext {
  db: SocialDb;
  identity: IdentityPort;
  blobs: BlobStore;
  clock: Clock;
}

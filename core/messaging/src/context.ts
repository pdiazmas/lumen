import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { Readable } from 'node:stream';
import * as schema from './schema';

export type MessagingDb = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Lo que la mensajería necesita saber de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** La cuenta existe y no está congelada ni borrada. */
  isActive(accountId: string): Promise<boolean>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Sesiones abiertas de la cuenta: un dispositivo sin sesión ya no recibe. */
  openSessionIds(accountId: string): Promise<string[]>;
}

/** Aviso en tiempo real a un dispositivo de que tiene sobres nuevos. */
export interface DeliveryNotifier {
  notify(accountId: string, deviceId: number): void;
}

/** Almacén de objetos (S3 portable). Solo guarda bytes ya cifrados en el dispositivo. */
export interface BlobStore {
  put(key: string, body: Readable, maxBytes: number): Promise<number>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

/**
 * Servidor de llamadas (LiveKit autoalojado, MSG-17). Solo reenvía audio y vídeo cifrados en los
 * móviles con una clave que viaja por el chat cifrado: no puede verlos ni oírlos.
 */
export interface CallMedia {
  /** Dirección del servidor de medios para los móviles. */
  readonly url: string;
  /** Pase de corta duración para entrar en una sala con la identidad de la cuenta. */
  joinToken(room: string, accountId: string): Promise<string>;
}

export interface Clock {
  now(): Date;
}

export interface MessagingContext {
  db: MessagingDb;
  identity: IdentityPort;
  notifier: DeliveryNotifier;
  blobs: BlobStore;
  media: CallMedia;
  clock: Clock;
}

/** Quién llama: la cuenta y la sesión del dispositivo. */
export interface Caller {
  accountId: string;
  sessionId: string;
}

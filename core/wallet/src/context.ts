import type { BankingProvider, PublicProfile, SpendingLimits } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type WalletDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type WalletTx = Parameters<Parameters<WalletDb['transaction']>[0]>[0];

/** Lo que la Cartera necesita de la identidad, sin depender de su código (regla 6). */
export interface IdentityPort {
  /** Perfiles públicos de cuentas activas; `verified` dice si la identidad está comprobada. */
  profiles(ids: string[]): Promise<PublicProfile[]>;
  /** Si la cuenta existe y moderación no la ha cerrado: a una cerrada no se le ingresa nada. */
  isOpen(id: string): Promise<boolean>;
  /** Bloqueo global en cualquiera de los dos sentidos (NUC-19). */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Cuentas activas cuyo @usuario empieza por el texto, sin bloqueos (NUC-19). */
  search(viewerId: string, query: string): Promise<PublicProfile[]>;
}

export interface Clock {
  now(): Date;
}

export interface WalletContext {
  db: WalletDb;
  identity: IdentityPort;
  /** Entidad socia: en desarrollo y pruebas, el banco simulado (STACK.md). */
  bank: BankingProvider;
  clock: Clock;
  /** Topes de envío por día y por mes; sin ellos valen los de partida (`SPENDING_LIMITS`). */
  limits?: SpendingLimits;
  /** Días de espera para transferir a otros bancos; sin él vale `EXTERIOR_WAIT_DAYS`. */
  exteriorWaitDays?: number;
}

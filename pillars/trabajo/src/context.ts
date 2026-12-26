import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type TrabajoDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Clock {
  now(): Date;
}

/**
 * Lo único que Trabajo necesita de la identidad: saber si la persona es adulta verificada y si
 * entra con passkey o llave física, que es obligatorio para gestionar una empresa (EMP-09).
 */
export interface IdentityPort {
  isVerified(accountId: string): Promise<boolean>;
  /** De estas cuentas, las que pueden contratar: ni congeladas ni con una medida de moderación. */
  activeAmong(accountIds: string[]): Promise<Set<string>>;
  hasPasskey(accountId: string): Promise<boolean>;
  /** La cuenta con ese nombre de usuario, para sumarla al equipo de una empresa (EMP-01). */
  accountByUsername(username: string): Promise<string | null>;
}

/**
 * Lo único que Trabajo puede hacer con el dinero: pagar un turno de una persona a otra por la API
 * pública de la Cartera (AGENTS.md, reglas de Banco). `idempotencyKey` es el
 * contrato: repetirlo, aunque lo haga otra persona del equipo, devuelve el mismo movimiento.
 */
export interface WalletPort {
  pay(
    payerId: string,
    payment: { to: string; amountCents: number; concept: string; idempotencyKey: string },
  ): Promise<{ id: string }>;
}

export interface TrabajoContext {
  db: TrabajoDb;
  identity: IdentityPort;
  /** Sin Cartera (Banco apagado) se puede contratar, pero no pagar turnos desde la app. */
  wallet?: WalletPort;
  clock: Clock;
}

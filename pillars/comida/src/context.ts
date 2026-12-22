import type { MerchantCharge, MerchantRefund } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type ComidaDb = PgDatabase<PgQueryResultHKT, typeof schema>;
/** La base dentro de una transacción abierta. */
export type ComidaTx = Parameters<Parameters<ComidaDb['transaction']>[0]>[0];

/**
 * Lo único que Comida puede hacer con el dinero: cobrar y devolver por la API pública de la
 * Cartera (AGENTS.md, reglas de Banco). Devuelven el identificador del movimiento.
 */
export interface WalletPort {
  charge(accountId: string, charge: MerchantCharge): Promise<{ id: string }>;
  refund(accountId: string, refund: MerchantRefund): Promise<{ id: string }>;
}

export interface Clock {
  now(): Date;
}

export interface ComidaContext {
  db: ComidaDb;
  wallet: WalletPort;
  clock: Clock;
}

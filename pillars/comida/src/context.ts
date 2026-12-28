import type { MerchantCharge, MerchantPayout, MerchantRefund } from '@lumen/contracts';
import { sql } from 'drizzle-orm';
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
  /** El cobro hecho con una clave, si llegó a hacerse (EST-40). */
  findCharge(
    accountId: string,
    idempotencyKey: string,
  ): Promise<{ id: string; amountCents: number } | null>;
  /** Ingresa al dueño de un restaurante lo vendido, ya sin la comisión (COM-29). */
  payout(accountId: string, payout: MerchantPayout): Promise<{ id: string }>;
}

export interface Clock {
  now(): Date;
}

export interface ComidaContext {
  db: ComidaDb;
  wallet: WalletPort;
  /** De estas cuentas, las que pueden atender un restaurante: ni congeladas ni con una medida. */
  activeAmong(accountIds: string[]): Promise<Set<string>>;
  /** De estas cuentas, las que ha cerrado la moderación. */
  closedAmong(accountIds: string[]): Promise<Set<string>>;
  /** Las cerradas por estafa: no se les ingresa nada sin que soporte lo apruebe. */
  fundsHeldAmong(accountIds: string[]): Promise<Set<string>>;
  /** Si la cuenta tiene la identidad verificada (NUC-06). */
  isVerified(accountId: string): Promise<boolean>;
  /** Si una de las dos cuentas ha bloqueado a la otra. */
  isBlockedBetween(a: string, b: string): Promise<boolean>;
  /** Si la persona deja usar sus pedidos para recomendarle restaurantes (NUC-10). */
  mayUseOrders(accountId: string): Promise<boolean>;
  clock: Clock;
}

/**
 * Pone en fila lo que hace a la vez una misma cuenta: los topes por persona se cuentan con lo que ya
 * está guardado, no con lo que otra petición está a punto de guardar. Se suelta al acabar.
 */
export async function lockAccount(tx: ComidaTx, accountId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${accountId}, 0))`);
}

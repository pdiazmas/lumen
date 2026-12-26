import type { BlobStore, MerchantCharge, MerchantPayout, MerchantRefund } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type TiendaDb = PgDatabase<PgQueryResultHKT, typeof schema>;
/** La base dentro de una transacción abierta. */
export type TiendaTx = Parameters<Parameters<TiendaDb['transaction']>[0]>[0];

type Paid = { id: string };

/** Lo que la Tienda puede hacer con el dinero, por la API pública de la Cartera (reglas de Banco). */
export interface TiendaWallet {
  charge(buyerId: string, charge: MerchantCharge): Promise<Paid>;
  /** El cobro hecho con una clave, si llegó a hacerse. */
  findCharge(buyerId: string, key: string): Promise<(Paid & { amountCents: number }) | null>;
  refund(buyerId: string, refund: MerchantRefund): Promise<Paid>;
  /** Ingresa a quien vende lo suyo, ya sin las comisiones. */
  payout(sellerId: string, payout: MerchantPayout): Promise<Paid>;
}

export interface TiendaContext {
  db: TiendaDb;
  wallet: TiendaWallet;
  blobs: BlobStore;
  /** Si es una persona adulta verificada (NUC-06): hace falta para vender. */
  isVerified(accountId: string): Promise<boolean>;
  /** De estas cuentas, las que pueden atender una venta: ni congeladas ni con una medida. */
  activeAmong(accountIds: string[]): Promise<Set<string>>;
  clock: { now(): Date };
}

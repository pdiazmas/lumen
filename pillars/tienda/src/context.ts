import type { BlobStore, MerchantCharge, MerchantPayout, MerchantRefund } from '@lumen/contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { CardPayments } from './cards';
import * as schema from './schema';

export type TiendaDb = PgDatabase<PgQueryResultHKT, typeof schema>;
/** La base dentro de una transacción abierta. */
export type TiendaTx = Parameters<Parameters<TiendaDb['transaction']>[0]>[0];

type Paid = { id: string };

/**
 * Lo que la Tienda puede hacer con el dinero: por la API pública de la Cartera (reglas de Banco) o, en
 * la edición sin Banco, con tarjeta (`CardPayments`).
 */
export interface TiendaWallet {
  charge(buyerId: string, charge: MerchantCharge): Promise<Paid>;
  /** El cobro hecho con una clave, si llegó a hacerse. */
  findCharge(buyerId: string, key: string): Promise<(Paid & { amountCents: number }) | null>;
  refund(buyerId: string, refund: MerchantRefund): Promise<Paid>;
  /**
   * Ingresa a quien vende lo suyo, ya sin las comisiones, de lo cobrado en `paymentId`. Nulo si ahora
   * no puede cobrar: el dinero espera y se vuelve a intentar en cada repaso.
   */
  payout(
    sellerId: string,
    payout: MerchantPayout & { paymentId: string },
    /** La transacción que tiene el pedido bloqueado. */
    tx: TiendaTx,
  ): Promise<Paid | null>;
}

/** Lo que la Tienda pregunta a la identidad y a la Cartera sobre las personas. */
export interface TiendaPeople {
  /** De estas cuentas, las que pueden vender: activas, sin medidas y verificadas (NUC-06). */
  sellers(accountIds: string[]): Promise<Set<string>>;
  /** De estas cuentas, las que se ven: ni cerradas, ni congeladas, ni con una medida. */
  active(accountIds: string[]): Promise<Set<string>>;
  /** De estas cuentas, las cerradas por estafa a las que no se ingresa nada sin que soporte lo apruebe. */
  fundsHeld(accountIds: string[]): Promise<Set<string>>;
  /** Con quién hay un bloqueo, en cualquiera de los dos sentidos (NUC-19). */
  blockedIds(accountId: string): Promise<string[]>;
  /** Si tiene dónde cobrar lo que venda. */
  canCollect(accountId: string): Promise<boolean>;
}

export interface TiendaContext {
  db: TiendaDb;
  wallet: TiendaWallet;
  people: TiendaPeople;
  blobs: BlobStore;
  clock: { now(): Date };
  /** Los cobros con tarjeta, en la edición sin Banco; son también su `wallet`. */
  cards?: CardPayments;
}

/** Lo que cada persona pone de fuera de la Tienda. */
export type TiendaPorts = Pick<TiendaContext, 'wallet' | 'people' | 'cards'>;

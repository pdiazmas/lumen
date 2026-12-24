import {
  COMIDA_MIGRATIONS,
  comidaSchema,
  createComida,
  type Comida,
  type ComidaDb,
  type WalletPort,
} from '@lumen/comida';
import { initCrypto } from '@lumen/crypto';
import type { MerchantOrigin, Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/**
 * La Cartera vista desde un pilar que cobra: solo cobrar, devolver y liquidar (AGENTS.md, reglas de
 * Banco). Cada cobro queda a nombre de su pilar: la clave de uno no vale como pagada en otro.
 */
export const merchantWalletPort = (wallet: Wallet, origin: MerchantOrigin): WalletPort => ({
  charge: (accountId, charge) => wallet.merchants.charge(accountId, charge, origin),
  refund: (accountId, refund) => wallet.merchants.refund(accountId, refund),
  findCharge: (accountId, key) => wallet.merchants.findCharge(accountId, key, origin),
  payout: (accountId, payout) => wallet.merchants.payout(accountId, payout),
});

/**
 * Comida, si su base de datos está configurada. Necesita la Cartera para cobrar. Fuera de
 * producción arranca con los restaurantes de prueba.
 */
export async function bootstrapComida(
  config: AppConfig,
  wallet?: Wallet,
): Promise<{ comida?: Comida }> {
  if (!config.comida || !wallet) return {};
  await initCrypto();
  const { db } = await openDatabase(config.comida.databaseUrl, comidaSchema, COMIDA_MIGRATIONS);
  const comida = createComida({
    db: db as unknown as ComidaDb,
    wallet: merchantWalletPort(wallet, 'comida'),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') await comida.seedDemo();
  return { comida };
}

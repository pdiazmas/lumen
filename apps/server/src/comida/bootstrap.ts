import {
  COMIDA_MIGRATIONS,
  comidaSchema,
  createComida,
  type Comida,
  type ComidaContext,
} from '@lumen/comida';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { isVerified, merchantPort } from '../http/ports';

/** Lo que Comida pregunta a la identidad. */
export const comidaPeople = (
  identity: Identity,
): Omit<ComidaContext, 'db' | 'wallet' | 'clock'> => ({
  activeAmong: (ids) => identity.directory.activeAmong(ids),
  closedAmong: (ids) => identity.directory.closedAmong(ids),
  fundsHeldAmong: (ids) => identity.directory.fundsHeldAmong(ids),
  isVerified: isVerified(identity),
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  mayUseOrders: (id) => identity.consents.isGranted(id, 'cross_orders_food'),
});

/**
 * Comida, si su base de datos está configurada. Necesita la Cartera para cobrar. Fuera de
 * producción arranca con los restaurantes de prueba.
 */
export async function bootstrapComida(
  config: AppConfig,
  identity?: Identity,
  wallet?: Wallet,
): Promise<{ comida?: Comida }> {
  if (!config.comida || !identity || !wallet) return {};
  await initCrypto();
  const { db } = await openDatabase(config.comida.databaseUrl, comidaSchema, COMIDA_MIGRATIONS);
  const comida = createComida({
    db,
    wallet: merchantPort(wallet, 'comida'),
    ...comidaPeople(identity),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') await comida.seedDemo();
  return { comida };
}

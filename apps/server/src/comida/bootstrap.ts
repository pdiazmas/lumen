import { COMIDA_MIGRATIONS, comidaSchema, createComida, type Comida } from '@lumen/comida';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { merchantPort } from '../http/ports';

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
    wallet: merchantPort(wallet),
    activeAmong: (ids) => identity.directory.activeAmong(ids),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') await comida.seedDemo();
  return { comida };
}

import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createTienda,
  TIENDA_MIGRATIONS,
  tiendaSchema,
  type Tienda,
  type TiendaContext,
} from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { isVerified, merchantPort } from '../http/ports';
import { blobStore } from '../storage';

/** Lo que la Tienda ve del Núcleo: cobrar, devolver e ingresar, y si la persona está verificada y en activo. */
export const tiendaPorts = (
  identity: Identity,
  wallet: Wallet,
): Pick<TiendaContext, 'wallet' | 'isVerified' | 'activeAmong'> => ({
  wallet: merchantPort(wallet, 'tienda'),
  isVerified: isVerified(identity),
  activeAmong: (ids) => identity.directory.activeAmong(ids),
});

/** La Tienda, si su base de datos está configurada. Necesita la Cartera para cobrar. */
export async function bootstrapTienda(
  config: AppConfig,
  identity?: Identity,
  wallet?: Wallet,
): Promise<{ tienda?: Tienda }> {
  if (!config.tienda || !identity || !wallet) return {};
  await initCrypto();
  const { db } = await openDatabase(config.tienda.databaseUrl, tiendaSchema, TIENDA_MIGRATIONS);
  const tienda = createTienda({
    db,
    ...tiendaPorts(identity, wallet),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
  });
  return { tienda };
}

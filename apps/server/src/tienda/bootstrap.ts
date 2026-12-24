import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createTienda,
  TIENDA_MIGRATIONS,
  tiendaSchema,
  type Tienda,
  type TiendaContext,
  type TiendaDb,
} from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { merchantWalletPort } from '../comida/bootstrap';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { blobStore } from '../storage';
import { trabajoIdentityPort } from '../trabajo/bootstrap';

/** Lo que la Tienda ve del Núcleo: cobrar, devolver e ingresar, y si la persona está verificada. */
export const tiendaPorts = (
  identity: Identity,
  wallet: Wallet,
): Pick<TiendaContext, 'wallet' | 'isVerified'> => ({
  wallet: merchantWalletPort(wallet, 'tienda'),
  isVerified: trabajoIdentityPort(identity).isVerified,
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
    db: db as unknown as TiendaDb,
    ...tiendaPorts(identity, wallet),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
  });
  return { tienda };
}

import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createTienda,
  TIENDA_MIGRATIONS,
  tiendaSchema,
  type Tienda,
  type TiendaPorts,
} from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { merchantPort } from '../http/ports';
import { blobStore } from '../storage';

/** Lo que la Tienda ve del Núcleo: mover dinero, quién puede vender y quién ha bloqueado a quién. */
export const tiendaPorts = (identity: Identity, wallet: Wallet): TiendaPorts => ({
  wallet: merchantPort(wallet, 'tienda'),
  people: {
    // El directorio solo da cuentas activas y sin medidas de moderación.
    sellers: async (accountIds) => {
      const profiles = await identity.directory.profiles(accountIds);
      return new Set(profiles.filter((one) => one.verified).map((one) => one.accountId));
    },
    active: (accountIds) => identity.directory.activeAmong(accountIds),
    fundsHeld: (accountIds) => identity.directory.fundsHeldAmong(accountIds),
    blockedIds: (accountId) => identity.blocks.blockedIds(accountId),
    canCollect: async (accountId) => !!(await wallet.accounts.find(accountId)),
  },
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

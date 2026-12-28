import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createWallet,
  SandboxBank,
  WALLET_MIGRATIONS,
  walletSchema,
  type IdentityPort,
  type Wallet,
  type WalletContext,
} from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** La identidad vista desde la Cartera: perfiles con su verificación, bloqueos y búsqueda. */
export const walletIdentityPort = (identity: Identity): IdentityPort => ({
  profiles: (ids) => identity.directory.profiles(ids),
  isOpen: (id) => identity.directory.isOpen(id),
  async standing(id) {
    const [[own], active, held] = await Promise.all([
      identity.directory.profiles([id], id),
      identity.directory.isActive(id),
      identity.directory.fundsHeldAmong([id]),
    ]);
    return {
      name: own?.displayName ?? own?.username ?? '',
      verified: own?.verified ?? false,
      restricted: !active,
      fundsHeld: held.has(id),
    };
  },
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  search: (viewerId, query) => identity.directory.search(viewerId, query),
});

/** Cartera con el banco simulado (STACK.md), si su base de datos está configurada. */
export async function bootstrapWallet(
  config: AppConfig,
  identity?: Identity,
  owedWages?: WalletContext['owedWages'],
): Promise<{ wallet?: Wallet }> {
  if (!config.ledger || !identity) return {};
  await initCrypto();
  const { db } = await openDatabase(config.ledger.databaseUrl, walletSchema, WALLET_MIGRATIONS);
  return {
    wallet: createWallet({
      db,
      identity: walletIdentityPort(identity),
      bank: new SandboxBank(),
      clock: { now: () => new Date() },
      limits: config.ledger.limits,
      owedWages,
      exteriorWaitDays: config.ledger.exteriorWaitDays,
    }),
  };
}

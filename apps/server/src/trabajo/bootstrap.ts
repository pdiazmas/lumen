import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  TRABAJO_MIGRATIONS,
  createTrabajo,
  trabajoSchema,
  type IdentityPort,
  type Trabajo,
  type TrabajoDb,
  type WalletPort,
} from '@lumen/trabajo';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';

/** La identidad vista desde Trabajo: solo si la persona es adulta verificada (NUC-06). */
export const trabajoIdentityPort = (identity: Identity): IdentityPort => ({
  isVerified: async (accountId) => {
    const [profile] = await identity.directory.profiles([accountId]);
    return profile?.verified ?? false;
  },
});

/** La Cartera vista desde Trabajo: solo pagar un turno de una persona a otra (reglas de Banco). */
export const trabajoWalletPort = (wallet: Wallet): WalletPort => ({
  pay: (payerId, payment) => wallet.payments.pay(payerId, payment),
});

/**
 * Trabajo, si su base de datos está configurada. Fuera de producción arranca con las empresas y
 * ofertas de prueba.
 */
export async function bootstrapTrabajo(
  config: AppConfig,
  identity?: Identity,
  wallet?: Wallet,
): Promise<{ trabajo?: Trabajo }> {
  if (!config.trabajo || !identity) return {};
  await initCrypto();
  const { db } = await openDatabase(config.trabajo.databaseUrl, trabajoSchema, TRABAJO_MIGRATIONS);
  const trabajo = createTrabajo({
    db: db as unknown as TrabajoDb,
    identity: trabajoIdentityPort(identity),
    wallet: wallet && trabajoWalletPort(wallet),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') await trabajo.seedDemo();
  return { trabajo };
}

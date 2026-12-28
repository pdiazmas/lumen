import type { Comida } from '@lumen/comida';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  TRABAJO_MIGRATIONS,
  createTrabajo,
  trabajoSchema,
  type IdentityPort,
  type Trabajo,
  type WalletPort,
} from '@lumen/trabajo';
import type { Wallet } from '@lumen/wallet';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { isVerified } from '../http/ports';

/**
 * La identidad vista desde Trabajo: si la persona es adulta verificada (NUC-06) y si tiene passkey
 * (EMP-09). Donde la passkey no es obligatoria (desarrollo y pruebas, sin dominio propio para
 * crearlas) se da por buena.
 */
export const trabajoIdentityPort = (identity: Identity, requirePasskey = false): IdentityPort => ({
  isVerified: isVerified(identity),
  activeAmong: (ids) => identity.directory.activeAmong(ids),
  restrictedAmong: (ids) => identity.directory.restrictedAmong(ids),
  hasPasskey: async (accountId) =>
    !requirePasskey || (await identity.passkeys.list(accountId)).length > 0,
  accountByUsername: async (username) =>
    (await identity.directory.byUsername(username))?.accountId ?? null,
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  blockedAmong: async (accountId, others) => {
    const blocked = new Set(await identity.blocks.blockedIds(accountId));
    return new Set(others.filter((id) => blocked.has(id)));
  },
});

/**
 * La Cartera vista desde Trabajo: solo pagar un turno de una persona a otra (reglas de Banco). En
 * el libro es una nómina (BAN-18); quien cobra lo lee como «Pago de turno».
 */
export const trabajoWalletPort = (wallet: Wallet): WalletPort => ({
  // La clave es el identificador del contrato (EST-58): consta en el asiento como su origen.
  pay: (payerId, payment) =>
    wallet.payments.payroll(payerId, payment, `contrato:${payment.idempotencyKey}`),
  canReceive: async (ids) => {
    const accounts = await wallet.accounts.byOwners(ids);
    return new Set(accounts.flatMap(({ ownerId }) => ownerId ?? []));
  },
  balance: async (accountId) =>
    (await wallet.accounts.status(accountId)).account?.balanceCents ?? 0,
});

/** Restaurantes de prueba que son también empresas de prueba: comparten nombre (TRA-29). */
const DEMO_VENUES = ['Can Segre'];

/**
 * Trabajo, si su base de datos está configurada. Fuera de producción arranca con las empresas y
 * ofertas de prueba.
 */
export async function bootstrapTrabajo(
  config: AppConfig,
  identity?: Identity,
  wallet?: Wallet,
  comida?: Pick<Comida, 'demoVenueId'>,
): Promise<{ trabajo?: Trabajo }> {
  if (!config.trabajo || !identity) return {};
  await initCrypto();
  const { db } = await openDatabase(config.trabajo.databaseUrl, trabajoSchema, TRABAJO_MIGRATIONS);
  const trabajo = createTrabajo({
    db,
    identity: trabajoIdentityPort(identity, config.trabajo.employerPasskeyRequired),
    wallet: wallet && trabajoWalletPort(wallet),
    clock: { now: () => new Date() },
  });
  if (config.env !== 'production') {
    await trabajo.seedDemo();
    for (const name of comida ? DEMO_VENUES : []) {
      const restaurantId = await comida!.demoVenueId(name);
      if (restaurantId) await trabajo.linkDemoVenue(name, restaurantId);
    }
  }
  return { trabajo };
}

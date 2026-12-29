import { FakeStoreBilling, sellsPlans } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import {
  createIdentity,
  deriveIdentityKeys,
  FakeIdentityVerifier,
  IDENTITY_MIGRATIONS,
  identitySchema,
  systemClock,
  type Identity,
} from '@lumen/identity';
import type { MessageSender } from '@lumen/contracts';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { DevOutbox } from './dev-outbox';
import { createMessageSender } from './message-delivery';

/**
 * Prepara el módulo de identidad: conexión, migraciones y proveedores. La verificación de
 * identidad y las compras aún son simuladas, así que solo arranca en desarrollo y en la versión de
 * prueba alojada (falla cerrado). Los códigos salen por email y SMS si hay proveedor configurado; si
 * no, van al buzón simulado.
 */
export interface IdentityRuntime {
  identity?: Identity;
  devOutbox?: DevOutbox;
  /** Por donde salen los correos y SMS, también los de otros módulos. */
  sender?: MessageSender;
  close?: () => Promise<void>;
}

export async function bootstrapIdentity(config: AppConfig): Promise<IdentityRuntime> {
  if (!config.identity) return {};
  if (!config.devOutbox) {
    throw new Error(
      'La verificación de identidad es simulada: la identidad solo arranca en desarrollo o preview.',
    );
  }
  await initCrypto();
  const { db, close } = await openDatabase(
    config.identity.databaseUrl,
    identitySchema,
    IDENTITY_MIGRATIONS,
    { variable: 'IDENTITY_MASTER_KEY', value: config.identity.masterKey },
  );

  const devOutbox = new DevOutbox();
  const sender = createMessageSender(config, devOutbox);
  const identity = await createIdentity({
    db,
    keys: deriveIdentityKeys(config.identity.masterKey),
    clock: systemClock,
    sender,
    verifier: new FakeIdentityVerifier(config.identity.fakeKycOutcome),
    recoveryOpen: config.identity.recoveryOpen,
    webauthn: config.identity.webauthn,
    billing: sellsPlans(config.pillars) ? new FakeStoreBilling() : null,
  });
  return { identity, devOutbox, sender, close };
}

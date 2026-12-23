import { FakeStoreBilling } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import {
  createIdentity,
  deriveIdentityKeys,
  FakeIdentityVerifier,
  IDENTITY_MIGRATIONS,
  identitySchema,
  systemClock,
  type Identity,
  type IdentityDb,
} from '@lumen/identity';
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
  );

  const devOutbox = new DevOutbox();
  const identity = await createIdentity({
    db: db as unknown as IdentityDb,
    keys: deriveIdentityKeys(config.identity.masterKey),
    clock: systemClock,
    sender: createMessageSender(config, devOutbox),
    verifier: new FakeIdentityVerifier(config.identity.fakeKycOutcome),
    webauthn: config.identity.webauthn,
    billing: new FakeStoreBilling(),
  });
  return { identity, devOutbox, close };
}

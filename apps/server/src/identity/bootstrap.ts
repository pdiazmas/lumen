import { FakeStoreBilling, type MessageSender } from '@lumen/contracts';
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

/**
 * Prepara el módulo de identidad: conexión, migraciones y proveedores. Sin proveedores reales de
 * SMS, email y verificación solo arranca en desarrollo y en la versión de prueba alojada, con
 * adaptadores falsos (falla cerrado).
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
      'No hay proveedor de SMS y email configurado: la identidad solo arranca en desarrollo o preview.',
    );
  }
  await initCrypto();
  const { db, close } = await openDatabase(
    config.identity.databaseUrl,
    identitySchema,
    IDENTITY_MIGRATIONS,
  );

  const devOutbox = new DevOutbox();
  const sender: MessageSender = devOutbox;
  const identity = await createIdentity({
    db: db as unknown as IdentityDb,
    keys: deriveIdentityKeys(config.identity.masterKey),
    clock: systemClock,
    sender,
    verifier: new FakeIdentityVerifier(config.identity.fakeKycOutcome),
    webauthn: config.identity.webauthn,
    billing: new FakeStoreBilling(),
  });
  return { identity, devOutbox, close };
}

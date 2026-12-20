import type { MessageSender } from '@lumen/contracts';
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
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { AppConfig } from '../config';
import { DevOutbox } from './dev-outbox';

/**
 * Prepara el módulo de identidad: conexión, migraciones y proveedores. Sin proveedores reales de
 * SMS, email y verificación solo arranca en desarrollo, con adaptadores falsos (falla cerrado).
 */
export interface IdentityRuntime {
  identity?: Identity;
  devOutbox?: DevOutbox;
  close?: () => Promise<void>;
}

export async function bootstrapIdentity(config: AppConfig): Promise<IdentityRuntime> {
  if (!config.identity) return {};
  if (config.env !== 'development') {
    throw new Error(
      'No hay proveedor de SMS y email configurado: la identidad solo arranca en desarrollo.',
    );
  }
  const pool = new Pool({ connectionString: config.identity.databaseUrl, max: 10 });
  const db = drizzle({ client: pool, schema: identitySchema });
  await migrate(db, { migrationsFolder: IDENTITY_MIGRATIONS });

  const devOutbox = new DevOutbox();
  const sender: MessageSender = devOutbox;
  const identity = await createIdentity({
    db: db as unknown as IdentityDb,
    keys: deriveIdentityKeys(config.identity.masterKey),
    clock: systemClock,
    sender,
    verifier: new FakeIdentityVerifier(config.identity.fakeKycOutcome),
    webauthn: config.identity.webauthn,
  });
  return { identity, devOutbox, close: () => pool.end() };
}

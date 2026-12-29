import { FakeStoreBilling, paysByCard, sellsPlans } from '@lumen/contracts';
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
import { DiditVerifier } from './didit';
import { createMessageSender } from './message-delivery';

/**
 * Prepara el módulo de identidad: conexión, migraciones y proveedores. La verificación de
 * identidad es simulada sin las claves de Didit, y las compras lo son siempre: con algo simulado solo
 * arranca en desarrollo y en la versión de prueba alojada (falla cerrado). Los códigos salen por email y SMS si hay proveedor configurado; si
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
  const { didit } = config.identity;
  const simulated = [
    ...(didit ? [] : ['la verificación de identidad']),
    ...(sellsPlans(config.pillars) ? ['las compras'] : []),
    ...(config.pillars.includes('tienda') && paysByCard(config.pillars) && !config.stripe
      ? ['el cobro de la Tienda']
      : []),
    ...(config.email || config.sms ? [] : ['el envío de códigos']),
  ];
  if (!config.devOutbox && simulated.length > 0)
    throw new Error(`En producción no puede haber nada simulado: falta ${simulated.join(', ')}.`);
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
    verifier: didit
      ? new DiditVerifier(didit)
      : new FakeIdentityVerifier(config.identity.fakeKycOutcome),
    recoveryOpen: config.identity.recoveryOpen,
    reviewer: config.identity.reviewer,
    webauthn: config.identity.webauthn,
    billing: sellsPlans(config.pillars) ? new FakeStoreBilling() : null,
  });
  return { identity, devOutbox, sender, close };
}

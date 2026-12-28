import {
  CITAS_MIGRATIONS,
  citasSchema,
  createCitas,
  deriveCitasKeys,
  type Citas,
  type IdentityPort,
} from '@lumen/citas';
import { Logger } from '@nestjs/common';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { blobStore } from '../storage';

export interface CitasRuntime {
  citas?: Citas;
  close?: () => Promise<void>;
}

/** La identidad vista desde Citas: perfiles con su verificación y bloqueos. */
export const citasIdentityPort = (identity: Identity): IdentityPort => ({
  profiles: (ids, viewerId) => identity.directory.profiles(ids, viewerId),
  anyProfiles: (ids) => identity.directory.anyProfiles(ids),
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  blockedIds: (id) => identity.blocks.blockedIds(id),
  accountsByPhones: (phones) => identity.directory.byPhones(phones),
  contactDigests: (ids) => identity.directory.contactDigests(ids),
  accountsByDigests: (digests) => identity.directory.accountsByDigests(digests),
  plusTiers: (ids) => identity.plus.tiers(ids),
});

export async function bootstrapCitas(
  config: AppConfig,
  identity?: Identity,
): Promise<CitasRuntime> {
  if (!config.citas || !identity) return {};
  await initCrypto();
  const { db, close } = await openDatabase(
    config.citas.databaseUrl,
    citasSchema,
    CITAS_MIGRATIONS,
    {
      variable: 'CITAS_MASTER_KEY',
      value: config.citas.masterKey,
    },
  );
  const citas = createCitas({
    db,
    identity: citasIdentityPort(identity),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
    keys: deriveCitasKeys(config.citas.masterKey),
    billing: identity.ctx.billing,
    warn: (message) => new Logger('Citas').warn(message),
  });
  return { citas, close };
}

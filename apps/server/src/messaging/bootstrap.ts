import type { Identity } from '@lumen/identity';
import {
  createMessaging,
  MemoryBlobStore,
  MESSAGING_MIGRATIONS,
  messagingSchema,
  type BlobStore,
  type CallMedia,
  type IdentityPort,
  type Messaging,
  type MessagingDb,
} from '@lumen/messaging';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { AppConfig } from '../config';
import { DeliveryHub } from './delivery-hub';
import { LiveKitMedia, noCallMedia } from './livekit';
import { S3BlobStore } from './s3-blobs';

export interface MessagingRuntime {
  messaging?: Messaging;
  hub?: DeliveryHub;
  close?: () => Promise<void>;
}

/** La identidad vista desde la mensajería: solo lo que necesita saber. */
export const identityPort = (identity: Identity): IdentityPort => ({
  isActive: (id) => identity.directory.isActive(id),
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  openSessionIds: (id) => identity.sessions.openIds(id),
});

/** Sin S3 configurado solo arranca en desarrollo, con almacén en memoria. */
function blobStore(config: AppConfig): BlobStore {
  if (config.s3) return new S3BlobStore(config.s3);
  if (config.env !== 'development') throw new Error('Falta el almacenamiento S3 de la mensajería.');
  return new MemoryBlobStore();
}

/** Sin LiveKit configurado solo arranca en desarrollo, sin llamadas. */
function callMedia(config: AppConfig): CallMedia {
  if (config.livekit) return new LiveKitMedia(config.livekit);
  if (config.env !== 'development') throw new Error('Falta el servidor de llamadas LiveKit.');
  return noCallMedia;
}

export async function bootstrapMessaging(
  config: AppConfig,
  identity?: Identity,
): Promise<MessagingRuntime> {
  if (!config.messaging || !identity) return {};
  const pool = new Pool({ connectionString: config.messaging.databaseUrl, max: 10 });
  const db = drizzle({ client: pool, schema: messagingSchema });
  await migrate(db, { migrationsFolder: MESSAGING_MIGRATIONS });
  const hub = new DeliveryHub();
  const messaging = createMessaging({
    db: db as unknown as MessagingDb,
    identity: identityPort(identity),
    notifier: hub,
    blobs: blobStore(config),
    media: callMedia(config),
    clock: { now: () => new Date() },
  });
  return { messaging, hub, close: () => pool.end() };
}

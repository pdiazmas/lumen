import type { Identity } from '@lumen/identity';
import {
  createMessaging,
  MESSAGING_MIGRATIONS,
  messagingSchema,
  type CallMedia,
  type IdentityPort,
  type Messaging,
} from '@lumen/messaging';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { blobStore } from '../storage';
import { DeliveryHub } from './delivery-hub';
import { LiveKitMedia, noCallMedia } from './livekit';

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

/** El canal de avisos: al cerrar las sesiones de una cuenta se cortan sus canales (MED-11). */
export function openHub(identity: Identity): DeliveryHub {
  const hub = new DeliveryHub();
  identity.sessions.onClosed = (accountId) => hub.drop(accountId);
  return hub;
}

/** Sin LiveKit solo arrancan, y sin llamadas, el desarrollo y la versión de prueba alojada. */
function callMedia(config: AppConfig): CallMedia {
  if (config.livekit) return new LiveKitMedia(config.livekit);
  if (!config.devOutbox) throw new Error('Falta el servidor de llamadas LiveKit.');
  return noCallMedia;
}

export async function bootstrapMessaging(
  config: AppConfig,
  identity?: Identity,
): Promise<MessagingRuntime> {
  if (!config.messaging || !identity) return {};
  const { db, close } = await openDatabase(
    config.messaging.databaseUrl,
    messagingSchema,
    MESSAGING_MIGRATIONS,
  );
  const hub = openHub(identity);
  const messaging = createMessaging({
    db,
    identity: identityPort(identity),
    notifier: hub,
    blobs: blobStore(config),
    media: callMedia(config),
    clock: { now: () => new Date() },
  });
  return { messaging, hub, close };
}

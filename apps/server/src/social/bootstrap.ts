import { LumenError, type PublicProfile } from '@lumen/contracts';
import { initCrypto } from '@lumen/crypto';
import type { Identity } from '@lumen/identity';
import {
  createSocial,
  SOCIAL_MIGRATIONS,
  socialSchema,
  type IdentityPort,
  type Social,
} from '@lumen/social';
import type { AppConfig } from '../config';
import { openDatabase } from '../database';
import { blobStore } from '../storage';

export interface SocialRuntime {
  social?: Social;
  close?: () => Promise<void>;
}

/** La identidad vista desde Social: solo lo que necesita saber. */
export const socialIdentityPort = (identity: Identity): IdentityPort => {
  const isOff = async (ids: string[]) => {
    const chosen = await identity.modes.chosen(ids, 'social');
    return (id: string) => chosen.get(id)?.enabled === false;
  };
  /** Con el modo Social apagado, para los demás es como si no estuviera (NUC-09). */
  const shown = async (profiles: PublicProfile[], viewerId?: string) => {
    const off = await isOff(profiles.map(({ accountId }) => accountId));
    return profiles.filter(({ accountId }) => accountId === viewerId || !off(accountId));
  };
  return {
    profiles: async (ids, viewerId) =>
      shown(await identity.directory.profiles(ids, viewerId), viewerId),
    byUsername: async (username, viewerId) => {
      const found = await identity.directory.byUsername(username);
      return found && ((await shown([found], viewerId))[0] ?? null);
    },
    assertModeOn: async (id) => {
      if ((await isOff([id]))(id)) throw new LumenError('MODE_DISABLED');
    },
    search: async (viewerId, query) =>
      shown(await identity.directory.search(viewerId, query), viewerId),
    isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
    unseenIds: async (viewerId) => {
      const unseen = await Promise.all([
        identity.blocks.blockedIds(viewerId),
        identity.directory.hiddenIds(),
        identity.modes.offIds('social'),
      ]);
      return [...new Set(unseen.flat())].filter((id) => id !== viewerId);
    },
    setDisplayName: (id, name) => identity.usernames.setDisplayName(id, name),
  };
};

export async function bootstrapSocial(
  config: AppConfig,
  identity?: Identity,
): Promise<SocialRuntime> {
  if (!config.social || !identity) return {};
  await initCrypto();
  const { db, close } = await openDatabase(
    config.social.databaseUrl,
    socialSchema,
    SOCIAL_MIGRATIONS,
  );
  const social = createSocial({
    db,
    identity: socialIdentityPort(identity),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
    videoMaxWidth: config.videoMaxWidth,
  });
  return { social, close };
}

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

/**
 * Cuánto vale la lista de cuentas que nadie ve. Un feed la pide varias veces y sale de recorrer
 * todas las cuentas; lo que se enseña se comprueba siempre al momento, esto afina los recuentos.
 */
const HIDDEN_MS = 5_000;

/** La identidad vista desde Social: solo lo que necesita saber. */
export const socialIdentityPort = (identity: Identity, hiddenMs = 0): IdentityPort => {
  let hidden: { ids: Promise<string[]>; until: number } | undefined;
  const hiddenIds = (): Promise<string[]> => {
    if (hidden && Date.now() < hidden.until) return hidden.ids;
    const ids = Promise.all([identity.directory.hiddenIds(), identity.modes.offIds('social')]);
    hidden = { ids: ids.then((lists) => lists.flat()), until: Date.now() + hiddenMs };
    // Un fallo no se guarda: la petición siguiente vuelve a preguntar.
    hidden.ids.catch(() => (hidden = undefined));
    return hidden.ids;
  };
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
      const unseen = await Promise.all([identity.blocks.blockedIds(viewerId), hiddenIds()]);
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
    identity: socialIdentityPort(identity, HIDDEN_MS),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
    videoMaxWidth: config.videoMaxWidth,
  });
  return { social, close };
}

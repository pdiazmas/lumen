import type { Identity } from '@lumen/identity';
import {
  createSocial,
  SOCIAL_MIGRATIONS,
  socialSchema,
  type IdentityPort,
  type Social,
  type SocialDb,
} from '@lumen/social';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { AppConfig } from '../config';
import { blobStore } from '../storage';

export interface SocialRuntime {
  social?: Social;
  close?: () => Promise<void>;
}

/** La identidad vista desde Social: solo lo que necesita saber. */
export const socialIdentityPort = (identity: Identity): IdentityPort => ({
  profiles: (ids) => identity.directory.profiles(ids),
  byUsername: (username) => identity.directory.byUsername(username),
  search: (viewerId, query) => identity.directory.search(viewerId, query),
  isBlockedBetween: (a, b) => identity.blocks.isBlockedBetween(a, b),
  blockedIds: (id) => identity.blocks.blockedIds(id),
  setDisplayName: (id, name) => identity.usernames.setDisplayName(id, name),
});

export async function bootstrapSocial(
  config: AppConfig,
  identity?: Identity,
): Promise<SocialRuntime> {
  if (!config.social || !identity) return {};
  const pool = new Pool({ connectionString: config.social.databaseUrl, max: 10 });
  const db = drizzle({ client: pool, schema: socialSchema });
  await migrate(db, { migrationsFolder: SOCIAL_MIGRATIONS });
  const social = createSocial({
    db: db as unknown as SocialDb,
    identity: socialIdentityPort(identity),
    blobs: blobStore(config),
    clock: { now: () => new Date() },
  });
  return { social, close: () => pool.end() };
}

import { BestFriendsService } from './best-friends';
import type { SocialContext } from './context';
import { FollowService } from './follows';
import { ProfileService } from './profiles';

export * from './context';
export * as socialSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `social`. */
export const SOCIAL_MIGRATIONS = `${__dirname}/../drizzle`;

export function createSocial(ctx: SocialContext) {
  const follows = new FollowService(ctx);
  const profiles = new ProfileService(ctx, follows);
  const bestFriends = new BestFriendsService(ctx, follows);
  return {
    profiles,
    follows,
    bestFriends,
    /** Al bloquear, se deja de seguir en los dos sentidos y se sale de las listas (NUC-19). */
    onBlocked: (a: string, b: string) => follows.removeBetween(a, b),
    /** Borra todo lo de una cuenta al borrarla (NUC-24). */
    async purgeAccount(accountId: string): Promise<void> {
      await follows.purge(accountId);
      await bestFriends.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}
export type Social = ReturnType<typeof createSocial>;

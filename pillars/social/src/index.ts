import { ActivityService } from './activity';
import { BestFriendsService } from './best-friends';
import type { SocialContext } from './context';
import { FeedService } from './feed';
import { FollowService } from './follows';
import { HighlightService } from './highlights';
import { InteractionService } from './interactions';
import { MediaService } from './media';
import { PostService } from './posts';
import { ProfileService } from './profiles';
import { SaveService } from './saves';
import { StoryService } from './stories';
import { Tagging } from './tagging';
import { Visibility } from './visibility';

export * from './context';
export * as socialSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `social`. */
export const SOCIAL_MIGRATIONS = `${__dirname}/../drizzle`;

export function createSocial(ctx: SocialContext) {
  const follows = new FollowService(ctx);
  const visibility = new Visibility(ctx, follows);
  const tagging = new Tagging(ctx);
  const media = new MediaService(ctx, visibility);
  const posts = new PostService(ctx, visibility, media, tagging);
  const profiles = new ProfileService(ctx, follows, posts, media);
  const bestFriends = new BestFriendsService(ctx, follows);
  const interactions = new InteractionService(ctx, visibility, tagging);
  const saves = new SaveService(ctx, visibility, posts);
  const feed = new FeedService(ctx, visibility, follows, bestFriends, posts);
  const activity = new ActivityService(ctx, follows);
  const stories = new StoryService(ctx, visibility, follows, media, tagging);
  const highlights = new HighlightService(ctx, visibility, stories);
  return {
    profiles,
    follows,
    bestFriends,
    media,
    posts,
    interactions,
    saves,
    feed,
    activity,
    stories,
    highlights,
    /** Al bloquear, se deja de seguir en los dos sentidos y se sale de las listas (NUC-19). */
    onBlocked: (a: string, b: string) => follows.removeBetween(a, b),
    /** Borra todo lo de una cuenta al borrarla (NUC-24). */
    async purgeAccount(accountId: string): Promise<void> {
      await interactions.purge(accountId);
      await saves.purge(accountId);
      await feed.purge(accountId);
      await highlights.purge(accountId);
      await stories.purge(accountId);
      await posts.purge(accountId);
      await follows.purge(accountId);
      await bestFriends.purge(accountId);
      await profiles.purge(accountId);
    },
  };
}
export type Social = ReturnType<typeof createSocial>;

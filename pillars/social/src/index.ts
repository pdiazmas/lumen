import { ActivityService } from './activity';
import { AdService } from './ads';
import { socialCenterSource } from './center';
import { BestFriendsService } from './best-friends';
import { CollaborationService } from './collaborations';
import { EventService } from './events';
import { exportSocialAccount } from './export';
import type { SocialContext } from './context';
import { FeedService } from './feed';
import { FollowService } from './follows';
import { HighlightService } from './highlights';
import { InteractionService } from './interactions';
import { MediaService } from './media';
import { PostService } from './posts';
import { ProfileService } from './profiles';
import { RecommendationService } from './recommendations';
import { RepostService } from './reposts';
import { SafetyService } from './safety';
import { SocialModeration } from './moderation';
import { SaveService } from './saves';
import { SearchService } from './search';
import { StoryService } from './stories';
import { Tagging } from './tagging';
import { Visibility } from './visibility';

export type { AdVenue, ProductLookup } from './ads';
export * from './context';
export { SOCIAL_COPY } from './export';
export { stickerText } from './moderation';
export * as socialSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `social`. */
export const SOCIAL_MIGRATIONS = `${__dirname}/../drizzle`;

export function createSocial(ctx: SocialContext) {
  const follows = new FollowService(ctx);
  const visibility = new Visibility(ctx, follows);
  const safety = new SafetyService(ctx, follows, visibility);
  const tagging = new Tagging(ctx, safety);
  const media = new MediaService(ctx, visibility);
  const posts = new PostService(ctx, visibility, media, tagging, safety);
  const profiles = new ProfileService(ctx, follows, posts, media);
  const bestFriends = new BestFriendsService(ctx, follows);
  const interactions = new InteractionService(ctx, visibility, tagging, safety, follows);
  const saves = new SaveService(ctx, visibility, posts);
  const recommendations = new RecommendationService(ctx, visibility);
  const feed = new FeedService(
    ctx,
    visibility,
    follows,
    bestFriends,
    posts,
    safety,
    recommendations,
  );
  const ads = new AdService(ctx, visibility, posts, safety, recommendations);
  const collaborations = new CollaborationService(ctx, visibility, follows, safety);
  const events = new EventService(ctx, follows);
  const reposts = new RepostService(ctx, visibility, safety, posts);
  const search = new SearchService(ctx, visibility);
  const activity = new ActivityService(ctx, follows, collaborations, visibility, safety);
  const stories = new StoryService(ctx, visibility, follows, media, tagging, safety);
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
    recommendations,
    /** Anuncios intercalados en Reels (EMP-06). */
    ads,
    activity,
    stories,
    highlights,
    safety,
    collaborations,
    events,
    reposts,
    search,
    /** Retirar, devolver y enseñar contenido denunciado (TRV-07). */
    moderation: new SocialModeration(ctx, media),
    /** Actividad y publicaciones nuevas para el centro de avisos y el Inicio (TRV-02, TRV-04). */
    center: socialCenterSource(ctx, activity, events, safety, follows),
    /**
     * Al bloquear, se deja de seguir en los dos sentidos, se sale de las listas y se quitan
     * coautorías, reposts, comentarios, me gusta, menciones y restricciones entre las dos (NUC-19).
     */
    async onBlocked(a: string, b: string): Promise<void> {
      await follows.removeBetween(a, b);
      await collaborations.removeBetween(a, b);
      await events.removeBetween(a, b);
      await reposts.removeBetween(a, b);
      await interactions.removeBetween(a, b);
      await safety.removeBetween(a, b);
    },
    /** Copia de los datos de la cuenta (NUC-17). */
    exportAccount: (accountId: string) => exportSocialAccount(ctx, accountId),
    /** Borra todo lo de una cuenta al borrarla (NUC-24). */
    async purgeAccount(accountId: string): Promise<void> {
      await interactions.purge(accountId);
      await reposts.purge(accountId);
      await collaborations.purge(accountId);
      await events.purge(accountId);
      await safety.purge(accountId);
      await saves.purge(accountId);
      await recommendations.purge(accountId);
      await ads.purge(accountId);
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

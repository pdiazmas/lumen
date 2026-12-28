import {
  ActivitySchema,
  ReelAdsSchema,
  VenueAdsSchema,
  ExploreSearchSchema,
  RepostPageSchema,
  RestrictedListSchema,
  SafetyOverviewSchema,
  BestFriendsSchema,
  CollectionSchema,
  CommentPageSchema,
  CommentSchema,
  FollowResponseSchema,
  HighlightDetailSchema,
  HighlightListSchema,
  HashtagInfoSchema,
  LikeResponseSchema,
  MediaSchema,
  PeoplePageSchema,
  PostPageSchema,
  PostSchema,
  SavedOverviewSchema,
  SocialProfileSchema,
  StoryInsightsSchema,
  StoryListSchema,
  StorySchema,
  StoryTraySchema,
  type AdCreate,
  type AdEvent,
  type FeedMode,
  type ReelsScope,
  type Interest,
  type SafetyUpdate,
  type SocialReport,
  type Filter,
  type VideoDetails,
  type VideoUploadQuery,
  type HighlightSave,
  type StoryCreate,
  type HashtagQuery,
  type LumenTagRef,
  type PostCreate,
  type PostUpdate,
  type SocialProfileUpdate,
  type PostView,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';
import { counted } from '@/analytics/track';

const BASE = '/v1/social';
const id = (value: string) => encodeURIComponent(value);
const query = (params: Record<string, string | null | undefined>) => {
  const entries = Object.entries(params).filter((e): e is [string, string] => !!e[1]);
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : '';
};

export type PeopleList = 'seguidores' | 'seguidos' | 'solicitudes';

/** Perfil social, seguir y mejores amigos (SOC-01, SOC-02, SOC-03). */
export const socialApi = {
  own: () => authedRequest(`${BASE}/profile`, { schema: SocialProfileSchema }),
  update: (body: SocialProfileUpdate) =>
    authedRequest(`${BASE}/profile`, { method: 'PUT', body, schema: SocialProfileSchema }),
  profile: (username: string) =>
    authedRequest(`${BASE}/profiles/${id(username)}`, { schema: SocialProfileSchema }),
  people: (accountId: string, list: PeopleList, cursor?: string | null, q?: string) => {
    const path = {
      seguidores: `${BASE}/profiles/${id(accountId)}/followers`,
      seguidos: `${BASE}/profiles/${id(accountId)}/following`,
      solicitudes: `${BASE}/follow-requests`,
    }[list];
    return authedRequest(`${path}${query({ cursor, q })}`, {
      schema: PeoplePageSchema,
    });
  },
  follow: async (accountId: string) =>
    (
      await authedRequest(`${BASE}/follows/${id(accountId)}`, {
        method: 'POST',
        schema: FollowResponseSchema,
      })
    ).following,
  unfollow: (accountId: string) =>
    authedRequest(`${BASE}/follows/${id(accountId)}`, { method: 'DELETE' }),
  removeFollower: (accountId: string) =>
    authedRequest(`${BASE}/followers/${id(accountId)}`, { method: 'DELETE' }),
  accept: (accountId: string) =>
    authedRequest(`${BASE}/follow-requests/${id(accountId)}`, { method: 'POST' }),
  decline: (accountId: string) =>
    authedRequest(`${BASE}/follow-requests/${id(accountId)}`, { method: 'DELETE' }),
  bestFriends: () => authedRequest(`${BASE}/best-friends`, { schema: BestFriendsSchema }),
  setBestFriends: (accountIds: string[]) =>
    authedRequest(`${BASE}/best-friends`, {
      method: 'PUT',
      body: { accountIds },
      schema: BestFriendsSchema,
    }),
  setPhoto: (mediaId: string | null) =>
    authedRequest(`${BASE}/profile/photo`, {
      method: 'PUT',
      body: { mediaId },
      schema: SocialProfileSchema,
    }),
};

/** Publicaciones, feed, interacción, guardados, etiquetas y actividad (SOC-04, 11, 17, 30). */
export const postsApi = {
  uploadPhoto: (raw: Blob, filtro: Filter = 'normal') =>
    authedRequest(`${BASE}/media${query({ filtro })}`, { method: 'PUT', raw, schema: MediaSchema }),
  uploadVideo: (raw: Blob, trim: VideoUploadQuery) =>
    authedRequest(
      `${BASE}/media/video${query({
        filtro: trim.filtro,
        inicio: String(trim.inicio),
        fin: trim.fin === undefined ? null : String(trim.fin),
      })}`,
      { method: 'PUT', raw, schema: MediaSchema },
    ),
  videoDetails: (mediaId: string, body: VideoDetails) =>
    authedRequest(`${BASE}/media/${id(mediaId)}/details`, {
      method: 'PUT',
      body,
      schema: MediaSchema,
    }),
  /** Lo mirado en el feed, para las recomendaciones de quien lo manda (SOC-11). */
  views: (views: PostView[]) => authedRequest(`${BASE}/views`, { method: 'POST', body: { views } }),
  resetViews: () => authedRequest(`${BASE}/views`, { method: 'DELETE' }),
  reels: (scope: ReelsScope, cursor?: string | null) =>
    authedRequest(`${BASE}/reels${query({ scope, cursor })}`, { schema: PostPageSchema }),
  reelsOf: (accountId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/reels${query({ cursor })}`, {
      schema: PostPageSchema,
    }),
  create: (body: PostCreate) =>
    authedRequest(`${BASE}/posts`, { method: 'POST', body, schema: PostSchema }).then(
      counted('social.publicado', 'social'),
    ),
  get: (postId: string) => authedRequest(`${BASE}/posts/${id(postId)}`, { schema: PostSchema }),
  update: (postId: string, body: PostUpdate) =>
    authedRequest(`${BASE}/posts/${id(postId)}`, { method: 'PUT', body, schema: PostSchema }),
  remove: (postId: string) => authedRequest(`${BASE}/posts/${id(postId)}`, { method: 'DELETE' }),
  byAuthor: (accountId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/posts${query({ cursor })}`, {
      schema: PostPageSchema,
    }),
  feed: (mode: FeedMode, cursor?: string | null) =>
    authedRequest(`${BASE}/feed${query({ mode, cursor })}`, { schema: PostPageSchema }),
  like: (postId: string, liked: boolean) =>
    authedRequest(`${BASE}/posts/${id(postId)}/like`, {
      method: liked ? 'POST' : 'DELETE',
      schema: LikeResponseSchema,
    }),
  likers: (postId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/posts/${id(postId)}/likes${query({ cursor })}`, {
      schema: PeoplePageSchema,
    }),
  /** «No me interesa»: no se vuelve a recomendar. */
  notInterested: (postId: string) =>
    authedRequest(`${BASE}/posts/${id(postId)}/not-interested`, { method: 'PUT' }),
  comments: (postId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/posts/${id(postId)}/comments${query({ cursor })}`, {
      schema: CommentPageSchema,
    }),
  comment: (postId: string, body: string) =>
    authedRequest(`${BASE}/posts/${id(postId)}/comments`, {
      method: 'POST',
      body: { body },
      schema: CommentSchema,
    }),
  deleteComment: (commentId: string) =>
    authedRequest(`${BASE}/comments/${id(commentId)}`, { method: 'DELETE' }),
  likeComment: (commentId: string, liked: boolean) =>
    authedRequest(`${BASE}/comments/${id(commentId)}/like`, {
      method: liked ? 'POST' : 'DELETE',
    }),
  save: (postId: string, collectionId: string | null) =>
    authedRequest(`${BASE}/posts/${id(postId)}/save`, { method: 'PUT', body: { collectionId } }),
  unsave: (postId: string) =>
    authedRequest(`${BASE}/posts/${id(postId)}/save`, { method: 'DELETE' }),
  saved: () => authedRequest(`${BASE}/saved`, { schema: SavedOverviewSchema }),
  savedPosts: (collectionId?: string | null, cursor?: string | null) =>
    authedRequest(`${BASE}/saved/posts${query({ collectionId, cursor })}`, {
      schema: PostPageSchema,
    }),
  createCollection: (name: string) =>
    authedRequest(`${BASE}/collections`, {
      method: 'POST',
      body: { name },
      schema: CollectionSchema,
    }),
  renameCollection: (collectionId: string, name: string) =>
    authedRequest(`${BASE}/collections/${id(collectionId)}`, { method: 'PUT', body: { name } }),
  deleteCollection: (collectionId: string) =>
    authedRequest(`${BASE}/collections/${id(collectionId)}`, { method: 'DELETE' }),
  hashtag: (tag: string) =>
    authedRequest(`${BASE}/hashtags/${id(tag)}`, { schema: HashtagInfoSchema }),
  hashtagPosts: (tag: string, order: HashtagQuery['order'], cursor?: string | null) =>
    authedRequest(`${BASE}/hashtags/${id(tag)}/posts${query({ order, cursor })}`, {
      schema: PostPageSchema,
    }),
  followHashtag: (tag: string, follow: boolean) =>
    authedRequest(`${BASE}/hashtags/${id(tag)}/follow`, {
      method: follow ? 'POST' : 'DELETE',
      schema: HashtagInfoSchema,
    }),
  activity: () => authedRequest(`${BASE}/activity`, { schema: ActivitySchema }),
};

/** Historias y destacadas (SOC-08, SOC-09). */
export const storiesApi = {
  create: (body: StoryCreate) =>
    authedRequest(`${BASE}/stories`, { method: 'POST', body, schema: StorySchema }),
  tray: () => authedRequest(`${BASE}/stories/tray`, { schema: StoryTraySchema }),
  mine: () => authedRequest(`${BASE}/stories/mine`, { schema: StoryListSchema }),
  ofAuthor: (accountId: string) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/stories`, { schema: StoryListSchema }),
  get: (storyId: string) =>
    authedRequest(`${BASE}/stories/${id(storyId)}`, { schema: StorySchema }),
  view: (storyId: string) =>
    authedRequest(`${BASE}/stories/${id(storyId)}/view`, { method: 'POST' }),
  vote: (storyId: string, option: number) =>
    authedRequest(`${BASE}/stories/${id(storyId)}/poll`, {
      method: 'POST',
      body: { option },
      schema: StorySchema,
    }),
  answer: (storyId: string, text: string) =>
    authedRequest(`${BASE}/stories/${id(storyId)}/answers`, { method: 'POST', body: { text } }),
  insights: (storyId: string) =>
    authedRequest(`${BASE}/stories/${id(storyId)}/insights`, { schema: StoryInsightsSchema }),
  remove: (storyId: string) =>
    authedRequest(`${BASE}/stories/${id(storyId)}`, { method: 'DELETE' }),
  highlights: (accountId: string) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/highlights`, { schema: HighlightListSchema }),
  highlight: (highlightId: string) =>
    authedRequest(`${BASE}/highlights/${id(highlightId)}`, { schema: HighlightDetailSchema }),
  saveHighlight: (highlightId: string | null, body: HighlightSave) =>
    authedRequest(highlightId ? `${BASE}/highlights/${id(highlightId)}` : `${BASE}/highlights`, {
      method: highlightId ? 'PUT' : 'POST',
      body,
      schema: HighlightDetailSchema,
    }),
  removeHighlight: (highlightId: string) =>
    authedRequest(`${BASE}/highlights/${id(highlightId)}`, { method: 'DELETE' }),
};

/** Anuncios en Reels (EMP-06). */
export const adsApi = {
  forReels: () => authedRequest(`${BASE}/reels/ads`, { schema: ReelAdsSchema }),
  /** Si no llega no pasa nada: solo se pierde el apunte. */
  record: (adId: string, event: AdEvent['event']) =>
    void authedRequest(`${BASE}/ads/${id(adId)}/events`, { method: 'POST', body: { event } }).catch(
      () => undefined,
    ),
  ofVenue: (venueId: string) =>
    authedRequest(`${BASE}/venues/${id(venueId)}/ads`, { schema: VenueAdsSchema }),
  create: (venueId: string, body: AdCreate) =>
    authedRequest(`${BASE}/venues/${id(venueId)}/ads`, { method: 'POST', body }),
  setActive: (adId: string, active: boolean) =>
    authedRequest(`${BASE}/ads/${id(adId)}`, { method: 'PUT', body: { active } }),
  remove: (adId: string) => authedRequest(`${BASE}/ads/${id(adId)}`, { method: 'DELETE' }),
};

/** Explorar, lugares, reposts, coautorías y archivo (SOC-12, 14, 16, 33). */
export const discoveryApi = {
  explore: (interest?: Interest | null, cursor?: string | null) =>
    authedRequest(`${BASE}/explore${query({ interest, cursor })}`, { schema: PostPageSchema }),
  search: (q: string) =>
    authedRequest(`${BASE}/explore/search${query({ q })}`, { schema: ExploreSearchSchema }),
  place: (name: string, cursor?: string | null) =>
    authedRequest(`${BASE}/places${query({ name, cursor })}`, { schema: PostPageSchema }),
  lumenTagged: (tag: LumenTagRef, cursor?: string | null) =>
    authedRequest(`${BASE}/lumen-tagged${query({ ...tag, cursor })}`, { schema: PostPageSchema }),
  repost: (postId: string, note: string | null) =>
    authedRequest(`${BASE}/posts/${id(postId)}/repost`, { method: 'PUT', body: { note } }),
  unrepost: (postId: string) =>
    authedRequest(`${BASE}/posts/${id(postId)}/repost`, { method: 'DELETE' }),
  repostsOf: (accountId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/reposts${query({ cursor })}`, {
      schema: RepostPageSchema,
    }),
  tagged: (accountId: string, cursor?: string | null) =>
    authedRequest(`${BASE}/profiles/${id(accountId)}/tagged${query({ cursor })}`, {
      schema: PostPageSchema,
    }),
  setCollaborators: (postId: string, accountIds: string[]) =>
    authedRequest(`${BASE}/posts/${id(postId)}/collaborators`, {
      method: 'PUT',
      body: { accountIds },
      schema: PostSchema,
    }),
  answerCollab: (postId: string, accept: boolean) =>
    authedRequest(`${BASE}/posts/${id(postId)}/collaboration`, {
      method: 'PUT',
      body: { accept },
    }),
  untag: (postId: string) => authedRequest(`${BASE}/posts/${id(postId)}/tag`, { method: 'DELETE' }),
  archive: (postId: string, archived: boolean) =>
    authedRequest(`${BASE}/posts/${id(postId)}/archive`, {
      method: 'PUT',
      body: { archived },
      schema: PostSchema,
    }),
  archived: (cursor?: string | null) =>
    authedRequest(`${BASE}/archive/posts${query({ cursor })}`, { schema: PostPageSchema }),
};

/** Controles de seguridad, restringidos y denuncias (SOC-24, SOC-36). */
export const controlsApi = {
  overview: () => authedRequest(`${BASE}/safety`, { schema: SafetyOverviewSchema }),
  /** Solo lo que cambia: así dos cambios seguidos no se deshacen entre sí. */
  update: (body: SafetyUpdate) =>
    authedRequest(`${BASE}/safety`, { method: 'PUT', body, schema: SafetyOverviewSchema }),
  limit: (days: number | null) =>
    authedRequest(`${BASE}/safety/limit`, {
      method: 'PUT',
      body: { days },
      schema: SafetyOverviewSchema,
    }),
  restricted: () => authedRequest(`${BASE}/restricted`, { schema: RestrictedListSchema }),
  restrict: (accountId: string, on: boolean) =>
    on
      ? authedRequest(`${BASE}/restricted`, { method: 'POST', body: { accountId } })
      : authedRequest(`${BASE}/restricted/${id(accountId)}`, { method: 'DELETE' }),
  muted: () => authedRequest(`${BASE}/muted`, { schema: RestrictedListSchema }),
  mute: (accountId: string, on: boolean) =>
    authedRequest(`${BASE}/muted/${id(accountId)}`, { method: on ? 'PUT' : 'DELETE' }),
  report: (body: SocialReport) => authedRequest(`${BASE}/reports`, { method: 'POST', body }),
};

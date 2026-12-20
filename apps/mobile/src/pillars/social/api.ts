import {
  ActivitySchema,
  BestFriendsSchema,
  CollectionSchema,
  CommentPageSchema,
  CommentSchema,
  FollowResponseSchema,
  HashtagInfoSchema,
  LikeResponseSchema,
  MediaSchema,
  PeoplePageSchema,
  PostPageSchema,
  PostSchema,
  SavedOverviewSchema,
  SocialProfileSchema,
  type FeedMode,
  type HashtagQuery,
  type PostCreate,
  type PostUpdate,
  type SocialProfileUpdate,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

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
  people: (accountId: string, list: PeopleList, cursor?: string | null) => {
    const path = {
      seguidores: `${BASE}/profiles/${id(accountId)}/followers`,
      seguidos: `${BASE}/profiles/${id(accountId)}/following`,
      solicitudes: `${BASE}/follow-requests`,
    }[list];
    return authedRequest(`${path}${query({ cursor })}`, {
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
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/media`, { method: 'PUT', raw, schema: MediaSchema }),
  create: (body: PostCreate) =>
    authedRequest(`${BASE}/posts`, { method: 'POST', body, schema: PostSchema }),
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

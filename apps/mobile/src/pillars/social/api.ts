import {
  BestFriendsSchema,
  FollowResponseSchema,
  PeoplePageSchema,
  SocialProfileSchema,
  type SocialProfileUpdate,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/social';
const id = (value: string) => encodeURIComponent(value);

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
    return authedRequest(cursor ? `${path}?cursor=${id(cursor)}` : path, {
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
};

import {
  DATING_CONSENT_VERSION,
  CreatedResponseSchema,
  DatingHiddenSchema,
  DatingMediaSchema,
  DatingPreferencesSchema,
  DatingProfileSchema,
  DatingStatusSchema,
  DiscoverSchema,
  EndedMatchesSchema,
  LikeResultSchema,
  MatchesSchema,
  MatchIdsSchema,
  MatchSchema,
  ReceivedLikesSchema,
  type PlanChange,
  type DatingPreferences,
  type DatingProfileInput,
  type DatingReport,
  type DatingVisibility,
  type LikeRequest,
  type LocationUpdate,
  type PassRequest,
} from '@lumen/contracts';
import { API_URL, ApiError } from '@/api/client';
import { authedRequest } from '@/state/session';
import { track } from '@/analytics/track';

const BASE = '/v1/citas';

/** Quien pide no puede entrar en Citas (sin verificar o retirado): lo pedido puede seguir ahí. */
export const isShut = (error: unknown) => error instanceof ApiError && error.code === 'FORBIDDEN';

/** Perfil de Citas, preferencias, media, Descubrir, likes, matches, denuncias, visibilidad y planes. */
export const citasApi = {
  status: () => authedRequest(`${BASE}/status`, { schema: DatingStatusSchema }),
  save: (body: DatingProfileInput) =>
    authedRequest(`${BASE}/profile`, { method: 'PUT', body, schema: DatingProfileSchema }),
  consent: () =>
    authedRequest(`${BASE}/consent`, { method: 'PUT', body: { version: DATING_CONSENT_VERSION } }),
  removeProfile: () => authedRequest(`${BASE}/profile`, { method: 'DELETE' }),
  profile: (accountId: string) =>
    authedRequest(`${BASE}/profiles/${encodeURIComponent(accountId)}`, {
      schema: DatingProfileSchema,
    }),
  setPreferences: (body: DatingPreferences) =>
    authedRequest(`${BASE}/preferences`, {
      method: 'PUT',
      body,
      schema: DatingPreferencesSchema,
    }),
  uploadPhoto: (raw: Blob) =>
    authedRequest(`${BASE}/media/photo`, { method: 'PUT', raw, schema: DatingMediaSchema }),
  uploadVoice: (raw: Blob) =>
    authedRequest(`${BASE}/media/voice`, { method: 'PUT', raw, schema: DatingMediaSchema }),
  discover: () => authedRequest(`${BASE}/discover`, { schema: DiscoverSchema }),
  like: async (body: LikeRequest) => {
    const result = await authedRequest(`${BASE}/likes`, {
      method: 'POST',
      body,
      schema: LikeResultSchema,
    });
    track('citas.like', 'citas');
    if (result.match) track('citas.match', 'citas');
    return result;
  },
  pass: (body: PassRequest) => authedRequest(`${BASE}/passes`, { method: 'POST', body }),
  locate: (body: LocationUpdate) => authedRequest(`${BASE}/location`, { method: 'PUT', body }),
  matches: () => authedRequest(`${BASE}/matches`, { schema: MatchesSchema }),
  matchIds: () => authedRequest(`${BASE}/matches/ids`, { schema: MatchIdsSchema }),
  endedMatches: () => authedRequest(`${BASE}/matches/ended`, { schema: EndedMatchesSchema }),
  match: (accountId: string) =>
    authedRequest(`${BASE}/matches/${encodeURIComponent(accountId)}`, { schema: MatchSchema }),
  unmatch: (accountId: string) =>
    authedRequest(`${BASE}/matches/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),
  report: (body: DatingReport) =>
    authedRequest(`${BASE}/reports`, { method: 'POST', body, schema: CreatedResponseSchema }),
  setVisibility: (body: DatingVisibility) =>
    authedRequest(`${BASE}/visibility`, { method: 'PUT', body }),
  receivedLikes: () => authedRequest(`${BASE}/likes/received`, { schema: ReceivedLikesSchema }),
  hidden: () => authedRequest(`${BASE}/hidden`, { schema: DatingHiddenSchema }),
  hideContacts: (phones: string[]) =>
    authedRequest(`${BASE}/hidden/contacts`, {
      method: 'PUT',
      body: { phones },
      schema: DatingHiddenSchema,
    }),
  showContacts: () => authedRequest(`${BASE}/hidden/contacts`, { method: 'DELETE' }),
  hidePerson: (accountId: string) =>
    authedRequest(`${BASE}/hidden`, { method: 'POST', body: { accountId } }),
  showPerson: (accountId: string) =>
    authedRequest(`${BASE}/hidden/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),
  /** Compra simulada: no se cobra nada (CIT-30). */
  setPlan: (body: PlanChange) => authedRequest(`${BASE}/plan`, { method: 'PUT', body }),
  /** Dejar el plan de pago, también con la cuenta congelada. */
  leavePlan: () => authedRequest(`${BASE}/plan`, { method: 'DELETE' }),
};

/** Foto o nota de voz de Citas; se pide con la sesión en la cabecera. */
export const citasMediaUrl = (id: string) => `${API_URL}${BASE}/media/${encodeURIComponent(id)}`;

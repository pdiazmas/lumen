import {
  CreatedResponseSchema,
  DatingMediaSchema,
  DatingPreferencesSchema,
  DatingProfileSchema,
  DatingStatusSchema,
  DiscoverSchema,
  LikeResultSchema,
  MatchesSchema,
  type DatingPreferences,
  type DatingProfileInput,
  type DatingReport,
  type LikeRequest,
  type LocationUpdate,
  type PassRequest,
} from '@lumen/contracts';
import { API_URL } from '@/api/client';
import { authedRequest } from '@/state/session';

const BASE = '/v1/citas';

/** Perfil de Citas, preferencias, fotos y notas de voz, Descubrir, likes y matches (CIT-01 a CIT-11, CIT-24, CIT-34, CIT-38). */
export const citasApi = {
  status: () => authedRequest(`${BASE}/status`, { schema: DatingStatusSchema }),
  save: (body: DatingProfileInput) =>
    authedRequest(`${BASE}/profile`, { method: 'PUT', body, schema: DatingProfileSchema }),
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
  like: (body: LikeRequest) =>
    authedRequest(`${BASE}/likes`, { method: 'POST', body, schema: LikeResultSchema }),
  pass: (body: PassRequest) => authedRequest(`${BASE}/passes`, { method: 'POST', body }),
  locate: (body: LocationUpdate) => authedRequest(`${BASE}/location`, { method: 'PUT', body }),
  matches: () => authedRequest(`${BASE}/matches`, { schema: MatchesSchema }),
  unmatch: (accountId: string) =>
    authedRequest(`${BASE}/matches/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),
  report: (body: DatingReport) =>
    authedRequest(`${BASE}/reports`, { method: 'POST', body, schema: CreatedResponseSchema }),
};

/** Foto o nota de voz de Citas; se pide con la sesión en la cabecera. */
export const citasMediaUrl = (id: string) => `${API_URL}${BASE}/media/${encodeURIComponent(id)}`;

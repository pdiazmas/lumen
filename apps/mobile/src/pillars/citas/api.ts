import {
  DatingMediaSchema,
  DatingPreferencesSchema,
  DatingProfileSchema,
  DatingStatusSchema,
  DiscoverSchema,
  LikeResultSchema,
  type DatingPreferences,
  type DatingProfileInput,
  type LikeRequest,
  type LocationUpdate,
  type PassRequest,
} from '@lumen/contracts';
import { API_URL } from '@/api/client';
import { authedRequest } from '@/state/session';

const BASE = '/v1/citas';

/** Perfil de Citas, preferencias, fotos y notas de voz, Descubrir y likes (CIT-01 a CIT-07, CIT-34). */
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
};

/** Foto o nota de voz de Citas; se pide con la sesión en la cabecera. */
export const citasMediaUrl = (id: string) => `${API_URL}${BASE}/media/${encodeURIComponent(id)}`;

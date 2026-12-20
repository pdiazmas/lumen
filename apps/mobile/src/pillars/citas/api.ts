import {
  DatingMediaSchema,
  DatingPreferencesSchema,
  DatingProfileSchema,
  DatingStatusSchema,
  type DatingPreferences,
  type DatingProfileInput,
} from '@lumen/contracts';
import { API_URL } from '@/api/client';
import { authedRequest } from '@/state/session';

const BASE = '/v1/citas';

/** Perfil de Citas, preferencias y sus fotos y notas de voz (CIT-01, CIT-02, CIT-03, CIT-34). */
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
};

/** Foto o nota de voz de Citas; se pide con la sesión en la cabecera. */
export const citasMediaUrl = (id: string) => `${API_URL}${BASE}/media/${encodeURIComponent(id)}`;

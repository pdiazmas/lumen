import {
  AccountBundlesResponseSchema,
  AccountDevicesResponseSchema,
  BackupInfoResponseSchema,
  DirectorySearchResponseSchema,
  InboxResponseSchema,
  KeyCountResponseSchema,
  RegisterDeviceResponseSchema,
  CreatedResponseSchema,
  SendMessageResponseSchema,
  type ReportRequest,
} from '@lumen/contracts';
import type { MessagingApi } from '@lumen/messaging/client';
import { requestBytes } from '@/api/client';
import { authedRequest, withSession } from '@/state/session';

const BASE = '/v1/messaging';

/** Protocolo de mensajería contra el servidor: solo viajan claves públicas y sobres cifrados. */
export const messagingApi: MessagingApi = {
  register: (body) =>
    authedRequest(`${BASE}/device`, { method: 'PUT', body, schema: RegisterDeviceResponseSchema }),
  uploadKeys: (body) => authedRequest(`${BASE}/one-time-keys`, { method: 'POST', body }),
  keyCount: () => authedRequest(`${BASE}/one-time-keys`, { schema: KeyCountResponseSchema }),
  bundles: (accountId) =>
    authedRequest(`${BASE}/keys/${encodeURIComponent(accountId)}`, {
      schema: AccountBundlesResponseSchema,
    }),
  devices: (accountId) =>
    authedRequest(`${BASE}/devices/${encodeURIComponent(accountId)}`, {
      schema: AccountDevicesResponseSchema,
    }),
  send: (body) =>
    authedRequest(`${BASE}/messages`, { method: 'POST', body, schema: SendMessageResponseSchema }),
  inbox: (after) =>
    authedRequest(`${BASE}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`, {
      schema: InboxResponseSchema,
    }),
  ack: (ids) => authedRequest(`${BASE}/messages/ack`, { method: 'POST', body: { ids } }),
};

/** Buscar personas para un chat nuevo y ver su perfil público (NUC-19: los bloqueos se respetan). */
export const directoryApi = {
  search: async (q: string) =>
    (
      await authedRequest(`/v1/directory?q=${encodeURIComponent(q)}`, {
        schema: DirectorySearchResponseSchema,
      })
    ).profiles,
  profiles: async (ids: string[]) =>
    (
      await authedRequest('/v1/profiles', {
        method: 'POST',
        body: { ids },
        schema: DirectorySearchResponseSchema,
      })
    ).profiles,
};

/** Copia de seguridad: el servidor solo recibe bytes ya cifrados en el móvil (MSG-28). */
export const backupApi = {
  info: async () =>
    (await authedRequest(`${BASE}/backup/info`, { schema: BackupInfoResponseSchema })).backup,
  upload: (body: Uint8Array) =>
    withSession((token) => requestBytes(`${BASE}/backup`, { method: 'PUT', body, token })),
  download: () => withSession((token) => requestBytes(`${BASE}/backup`, { token })),
  remove: () => authedRequest(`${BASE}/backup`, { method: 'DELETE' }),
};

/** Denuncia desde el chat: solo viaja lo que quien denuncia decide compartir (MSG-40). */
export const reportApi = {
  send: (body: ReportRequest) =>
    authedRequest(`${BASE}/reports`, { method: 'POST', body, schema: CreatedResponseSchema }),
};

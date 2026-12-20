import {
  ConsentHistoryResponseSchema,
  ConsentsResponseSchema,
  DataExportSchema,
  ModeSettingsSchema,
  ModesResponseSchema,
  type DataExportRequest,
  type ModeKey,
  type UpdateConsentsRequest,
  type UpdateModeRequest,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

/** Modos, privacidad por modo y consentimientos (NUC-09, NUC-10, NUC-23, NUC-24). */
export const privacyApi = {
  modes: async () => (await authedRequest('/v1/modes', { schema: ModesResponseSchema })).modes,
  updateMode: (mode: ModeKey, body: UpdateModeRequest) =>
    authedRequest(`/v1/modes/${mode}`, { method: 'PUT', body, schema: ModeSettingsSchema }),
  consents: async () =>
    (await authedRequest('/v1/consents', { schema: ConsentsResponseSchema })).consents,
  decide: async (body: UpdateConsentsRequest) =>
    (await authedRequest('/v1/consents', { method: 'PUT', body, schema: ConsentsResponseSchema }))
      .consents,
  history: async () =>
    (await authedRequest('/v1/consents/history', { schema: ConsentHistoryResponseSchema })).history,
  exportData: (body: DataExportRequest) =>
    authedRequest('/v1/privacy/export', { method: 'POST', body, schema: DataExportSchema }),
  deleteAccount: () => authedRequest('/v1/account', { method: 'DELETE', body: { confirm: true } }),
};

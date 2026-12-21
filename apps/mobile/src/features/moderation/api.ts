import { MyModerationSchema, type AccountReport, type AppealRequest } from '@lumen/contracts';
import { authedRequest } from '@/state/session';

/** Denuncias de cuentas, decisiones que te afectan y reclamaciones (TRV-07, CUM-02). */
export const moderationApi = {
  report: (body: AccountReport) => authedRequest('/v1/reports', { method: 'POST', body }),
  mine: () => authedRequest('/v1/moderation', { schema: MyModerationSchema }),
  appeal: (caseId: string, body: AppealRequest) =>
    authedRequest(`/v1/moderation/${encodeURIComponent(caseId)}/appeals`, {
      method: 'POST',
      body,
    }),
};

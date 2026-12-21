import { InvitationsSchema, PlusStatusSchema, type PlusSubscribe } from '@lumen/contracts';
import { counted } from '@/analytics/track';
import { authedRequest } from '@/state/session';

/** LUMEN Plus (NUC-21) e invitaciones (TRV-13). */
export const plusApi = {
  status: () => authedRequest('/v1/plus', { schema: PlusStatusSchema }),
  subscribe: (body: PlusSubscribe) =>
    authedRequest('/v1/plus', { method: 'POST', body, schema: PlusStatusSchema }).then(
      counted('plus.suscrito', 'nucleo'),
    ),
  cancel: () => authedRequest('/v1/plus/cancel', { method: 'POST', schema: PlusStatusSchema }),
  invitations: () => authedRequest('/v1/invitations', { schema: InvitationsSchema }),
  accept: (code: string) =>
    authedRequest('/v1/invitations/accept', { method: 'POST', body: { code } }),
};

import {
  ApprovalClaimSchema,
  ApprovalSchema,
  ApprovalStartSchema,
  LinkStartSchema,
  type LinkApproveRequest,
} from '@lumen/contracts';
import { z } from 'zod';
import { authedRequest } from '@/state/session';
import { request, WAKE_TIMEOUT_MS } from './client';
import { currentDevice } from './identity';

const PENDING = '/v1/account/approvals';

/** El móvil como autenticador (D-290), desde el navegador: pedir y recoger la respuesta. */
export const askPhone = {
  toEnter: () =>
    request('/v1/auth/link', {
      method: 'POST',
      body: { deviceName: currentDevice().name },
      schema: LinkStartSchema,
      timeoutMs: WAKE_TIMEOUT_MS,
    }),
  secondFactor: (pendingId: string) =>
    request('/v1/auth/second-factor/approval', {
      method: 'POST',
      body: { pendingId },
      schema: ApprovalStartSchema,
    }),
  confirmation: () =>
    authedRequest('/v1/account/confirmation/approval', {
      method: 'POST',
      schema: ApprovalStartSchema,
    }),
  answer: (requestId: string) =>
    request('/v1/auth/approval', {
      method: 'POST',
      body: { requestId },
      schema: ApprovalClaimSchema,
    }),
};

/** Y desde el móvil: ver lo que hay y contestar. */
export const approvalsApi = {
  pending: () => authedRequest(PENDING, { schema: z.array(ApprovalSchema) }),
  approve: (id: string, number: number) =>
    authedRequest(`${PENDING}/${id}`, { method: 'POST', body: { number } }),
  deny: (id: string) => authedRequest(`${PENDING}/${id}`, { method: 'DELETE' }),
  findLink: (code: string) =>
    authedRequest(`${PENDING}/link/find`, {
      method: 'POST',
      body: { code },
      schema: ApprovalSchema,
    }),
  approveLink: (body: LinkApproveRequest) =>
    authedRequest(`${PENDING}/link`, { method: 'POST', body }),
};

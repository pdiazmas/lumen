import {
  CallJoinResponseSchema,
  CreatedResponseSchema,
  type CallJoinResponse,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/messaging/calls';

/** Salas del servidor de llamadas: el servidor no sabe quién está invitado (MSG-17). */
export interface CallsApi {
  create(): Promise<string>;
  join(callId: string): Promise<CallJoinResponse>;
}

export const callsApi: CallsApi = {
  create: async () =>
    (await authedRequest(BASE, { method: 'POST', schema: CreatedResponseSchema })).id,
  join: (callId) =>
    authedRequest(`${BASE}/${encodeURIComponent(callId)}/join`, {
      method: 'POST',
      schema: CallJoinResponseSchema,
    }),
};

import {
  EventListSchema,
  SocialEventSchema,
  type EventAnswer,
  type EventContribution,
  type EventCreate,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/social/events';
const one = (eventId: string) => `${BASE}/${encodeURIComponent(eventId)}`;

/** Eventos con invitados y bote común (SOC-22). */
export const eventsApi = {
  list: () => authedRequest(BASE, { schema: EventListSchema }),
  get: (eventId: string) => authedRequest(one(eventId), { schema: SocialEventSchema }),
  create: (body: EventCreate) =>
    authedRequest(BASE, { method: 'POST', body, schema: SocialEventSchema }),
  invite: (eventId: string, guests: string[]) =>
    authedRequest(`${one(eventId)}/guests`, {
      method: 'POST',
      body: { guests },
      schema: SocialEventSchema,
    }),
  reply: (eventId: string, answer: EventAnswer) =>
    authedRequest(`${one(eventId)}/reply`, {
      method: 'PUT',
      body: { answer },
      schema: SocialEventSchema,
    }),
  cancel: (eventId: string) => authedRequest(one(eventId), { method: 'DELETE' }),
  leave: (eventId: string) => authedRequest(`${one(eventId)}/invitation`, { method: 'DELETE' }),
  contribute: (eventId: string, body: EventContribution) =>
    authedRequest(`${one(eventId)}/contributions`, {
      method: 'POST',
      body,
      schema: SocialEventSchema,
    }),
};

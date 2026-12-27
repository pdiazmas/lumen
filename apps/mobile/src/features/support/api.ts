import {
  ReceivedCasesSchema,
  SupportCaseSchema,
  SupportContactedSchema,
  SupportThreadSchema,
  type SupportContact,
  type SupportOpen,
  type SupportWrite,
} from '@lumen/contracts';
import { request } from '@/api/client';
import { authedRequest } from '@/state/session';
import { counted } from '@/analytics/track';

const casePath = (id: string) => `/v1/support/cases/${encodeURIComponent(id)}`;

/** Casos de soporte de la persona: abrir, leer y escribir (TRV-08). */
export const supportApi = {
  mine: () => authedRequest('/v1/support/cases', { schema: ReceivedCasesSchema }),
  open: (body: SupportOpen) =>
    authedRequest('/v1/support/cases', { method: 'POST', body, schema: SupportCaseSchema }).then(
      counted('soporte.caso-abierto', 'nucleo'),
    ),
  /** Sin sesión: para quien no puede entrar. */
  contact: (body: SupportContact) =>
    request('/v1/support/contact', { method: 'POST', body, schema: SupportContactedSchema }),
  thread: (id: string) => authedRequest(casePath(id), { schema: SupportThreadSchema }),
  write: (id: string, body: SupportWrite) =>
    authedRequest(`${casePath(id)}/messages`, { method: 'POST', body }),
};

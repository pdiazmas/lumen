import {
  BankAccountSchema,
  BankStatusSchema,
  MoneyRequestListSchema,
  MoneyRequestSchema,
  MovementPageSchema,
  MovementSchema,
  PayeeSchema,
  PayeesSchema,
  type BankAccountOpen,
  type MoneyRequestCreate,
  type MovementFilter,
  type PaymentCreate,
  type TopupCreate,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/banco';
const id = encodeURIComponent;

/** Cuenta, movimientos, recargas, pagos entre personas y peticiones de dinero. */
export const bancoApi = {
  status: () => authedRequest(`${BASE}/account`, { schema: BankStatusSchema }),
  open: (body: BankAccountOpen) =>
    authedRequest(`${BASE}/account`, { method: 'POST', body, schema: BankAccountSchema }),
  movements: (filter: MovementFilter, cursor: string | null) =>
    authedRequest(`${BASE}/movements?filter=${filter}${cursor ? `&cursor=${id(cursor)}` : ''}`, {
      schema: MovementPageSchema,
    }),
  movement: (movementId: string) =>
    authedRequest(`${BASE}/movements/${id(movementId)}`, { schema: MovementSchema }),
  topup: (body: TopupCreate) =>
    authedRequest(`${BASE}/topups`, { method: 'POST', body, schema: MovementSchema }),
  payees: (query: string) =>
    authedRequest(`${BASE}/payees${query ? `?q=${id(query)}` : ''}`, { schema: PayeesSchema }),
  payee: (accountId: string) =>
    authedRequest(`${BASE}/payees/${id(accountId)}`, { schema: PayeeSchema }),
  pay: (body: PaymentCreate) =>
    authedRequest(`${BASE}/payments`, { method: 'POST', body, schema: MovementSchema }),
  requests: () => authedRequest(`${BASE}/requests`, { schema: MoneyRequestListSchema }),
  ask: (body: MoneyRequestCreate) =>
    authedRequest(`${BASE}/requests`, { method: 'POST', body, schema: MoneyRequestSchema }),
  payRequest: (requestId: string, idempotencyKey: string) =>
    authedRequest(`${BASE}/requests/${id(requestId)}/pay`, {
      method: 'POST',
      body: { idempotencyKey },
      schema: MovementSchema,
    }),
  declineRequest: (requestId: string) =>
    authedRequest(`${BASE}/requests/${id(requestId)}/decline`, { method: 'POST' }),
  cancelRequest: (requestId: string) =>
    authedRequest(`${BASE}/requests/${id(requestId)}`, { method: 'DELETE' }),
};

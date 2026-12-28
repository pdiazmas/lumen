import {
  AllowanceSchema,
  BankAccountSchema,
  BankSecuritySchema,
  BankStatusSchema,
  DirectDebitListSchema,
  BeneficiaryListSchema,
  BlockedMerchantListSchema,
  CardDeclineListSchema,
  CardDetailsSchema,
  CardListSchema,
  CardSchema,
  CashbackSchema,
  DisputeListSchema,
  DisputeSchema,
  MoneyRequestListSchema,
  MoneyRequestSchema,
  MonthSummarySchema,
  MovementDetailsSchema,
  MovementOriginSchema,
  MovementPageSchema,
  MovementSchema,
  PayeeSchema,
  PayeesSchema,
  PotListSchema,
  PotSchema,
  ScheduledPaymentListSchema,
  ScheduledPaymentSchema,
  SplitListSchema,
  SplitSchema,
  StatementSchema,
  SubscriptionListSchema,
  TransferCheckResultSchema,
  type BankAccountOpen,
  type CardCreate,
  type CardPurchase,
  type CardUpdate,
  type DisputeCreate,
  type SimulatedDebit,
  type MoneyRequestCreate,
  type MovementFilter,
  type PaymentCreate,
  type PhysicalCardOrder,
  type PotCreate,
  type PotMove,
  type ScheduledPaymentCreate,
  type SepaTransferCreate,
  type SplitCreate,
  type TopupCreate,
  type TransferCheck,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';

const BASE = '/v1/banco';
const id = encodeURIComponent;

/**
 * Cuenta, movimientos, recargas, pagos entre personas, transferencias, peticiones, gastos
 * divididos, resumen del mes, huchas y tarjetas.
 */
export const bancoApi = {
  status: () => authedRequest(`${BASE}/account`, { schema: BankStatusSchema }),
  open: (body: BankAccountOpen) =>
    authedRequest(`${BASE}/account`, { method: 'POST', body, schema: BankAccountSchema }),
  movements: (filter: MovementFilter, cursor: string | null, search = '') =>
    authedRequest(
      `${BASE}/movements?filter=${filter}${search ? `&q=${id(search)}` : ''}${cursor ? `&cursor=${id(cursor)}` : ''}`,
      { schema: MovementPageSchema },
    ),
  movement: (movementId: string) =>
    authedRequest(`${BASE}/movements/${id(movementId)}`, { schema: MovementSchema }),
  movementDetails: (movementId: string) =>
    authedRequest(`${BASE}/movements/${id(movementId)}/details`, { schema: MovementDetailsSchema }),
  movementOrigin: (movementId: string) =>
    authedRequest(`${BASE}/movements/${id(movementId)}/origin`, { schema: MovementOriginSchema }),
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
  pots: () => authedRequest(`${BASE}/pots`, { schema: PotListSchema }),
  createPot: (body: PotCreate) =>
    authedRequest(`${BASE}/pots`, { method: 'POST', body, schema: PotSchema }),
  movePot: (potId: string, direction: 'deposits' | 'withdrawals', body: PotMove) =>
    authedRequest(`${BASE}/pots/${id(potId)}/${direction}`, {
      method: 'POST',
      body,
      schema: PotSchema,
    }),
  closePot: (potId: string) => authedRequest(`${BASE}/pots/${id(potId)}`, { method: 'DELETE' }),
  cards: () => authedRequest(`${BASE}/cards`, { schema: CardListSchema }),
  card: (cardId: string) => authedRequest(`${BASE}/cards/${id(cardId)}`, { schema: CardSchema }),
  cardDeclines: (cardId: string) =>
    authedRequest(`${BASE}/cards/${id(cardId)}/declines`, { schema: CardDeclineListSchema }),
  createCard: (body: CardCreate) =>
    authedRequest(`${BASE}/cards`, { method: 'POST', body, schema: CardSchema }),
  orderCard: (body: PhysicalCardOrder) =>
    authedRequest(`${BASE}/cards/physical`, { method: 'POST', body, schema: CardSchema }),
  updateCard: (cardId: string, body: CardUpdate) =>
    authedRequest(`${BASE}/cards/${id(cardId)}`, { method: 'PUT', body, schema: CardSchema }),
  activateCard: (cardId: string) =>
    authedRequest(`${BASE}/cards/${id(cardId)}/activation`, { method: 'POST', schema: CardSchema }),
  cancelCard: (cardId: string) =>
    authedRequest(`${BASE}/cards/${id(cardId)}`, { method: 'DELETE' }),
  cardDetails: (cardId: string) =>
    authedRequest(`${BASE}/cards/${id(cardId)}/details`, {
      method: 'POST',
      schema: CardDetailsSchema,
    }),
  purchase: (cardId: string, body: CardPurchase) =>
    authedRequest(`${BASE}/cards/${id(cardId)}/purchases`, {
      method: 'POST',
      body,
      schema: MovementSchema,
    }),
  beneficiaries: () => authedRequest(`${BASE}/beneficiaries`, { schema: BeneficiaryListSchema }),
  checkTransfer: (body: TransferCheck) =>
    authedRequest(`${BASE}/transfers/check`, {
      method: 'POST',
      body,
      schema: TransferCheckResultSchema,
    }),
  transfer: (body: SepaTransferCreate) =>
    authedRequest(`${BASE}/transfers`, { method: 'POST', body, schema: MovementSchema }),
  splits: () => authedRequest(`${BASE}/splits`, { schema: SplitListSchema }),
  split: (body: SplitCreate) =>
    authedRequest(`${BASE}/splits`, { method: 'POST', body, schema: SplitSchema }),
  summary: (month: string) =>
    authedRequest(`${BASE}/summary?month=${month}`, { schema: MonthSummarySchema }),
  statement: (month: string) =>
    authedRequest(`${BASE}/statement?month=${month}`, { schema: StatementSchema }),
  blockedMerchants: () =>
    authedRequest(`${BASE}/blocked-merchants`, { schema: BlockedMerchantListSchema }),
  blockMerchant: (merchant: string) =>
    authedRequest(`${BASE}/blocked-merchants`, { method: 'PUT', body: { merchant } }),
  unblockMerchant: (merchant: string) =>
    authedRequest(`${BASE}/blocked-merchants/removal`, { method: 'POST', body: { merchant } }),
  scheduled: () => authedRequest(`${BASE}/scheduled`, { schema: ScheduledPaymentListSchema }),
  schedule: (body: ScheduledPaymentCreate) =>
    authedRequest(`${BASE}/scheduled`, { method: 'POST', body, schema: ScheduledPaymentSchema }),
  cancelScheduled: (scheduledId: string) =>
    authedRequest(`${BASE}/scheduled/${id(scheduledId)}`, { method: 'DELETE' }),
  subscriptions: () => authedRequest(`${BASE}/subscriptions`, { schema: SubscriptionListSchema }),
  disputes: () => authedRequest(`${BASE}/disputes`, { schema: DisputeListSchema }),
  dispute: (movementId: string, body: DisputeCreate) =>
    authedRequest(`${BASE}/movements/${id(movementId)}/dispute`, {
      method: 'POST',
      body,
      schema: DisputeSchema,
    }),
  allowance: () => authedRequest(`${BASE}/allowance`, { schema: AllowanceSchema }),
  cashback: () => authedRequest(`${BASE}/cashback`, { schema: CashbackSchema }),
  debits: () => authedRequest(`${BASE}/debits`, { schema: DirectDebitListSchema }),
  setMandate: (mandateId: string, allowed: boolean) =>
    authedRequest(`${BASE}/debits/mandates/${id(mandateId)}`, { method: 'PUT', body: { allowed } }),
  returnDebit: (movementId: string, idempotencyKey: string) =>
    authedRequest(`${BASE}/debits/${id(movementId)}/return`, {
      method: 'POST',
      body: { idempotencyKey },
      schema: MovementSchema,
    }),
  simulateDebit: (body: SimulatedDebit) =>
    authedRequest(`${BASE}/debits/simulated`, { method: 'POST', body, schema: MovementSchema }),
  security: () => authedRequest(`${BASE}/security`, { schema: BankSecuritySchema }),
  releaseHold: () => authedRequest(`${BASE}/security/release`, { method: 'POST' }),
  claimCashback: (idempotencyKey: string) =>
    authedRequest(`${BASE}/cashback/claim`, {
      method: 'POST',
      body: { idempotencyKey },
      schema: MovementSchema,
    }),
  setBudget: (limitCents: number | null) =>
    authedRequest(`${BASE}/budget`, { method: 'PUT', body: { limitCents } }),
};

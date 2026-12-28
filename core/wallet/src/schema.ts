import type {
  CardChannel,
  CardCategory,
  CardDeclineReason,
  CardKind,
  CardStatus,
  DisputeReason,
  DisputeStatus,
  EmploymentStatus,
  MoneyRequestStatus,
  MovementKind,
  SchedulePeriod,
  TopupSource,
} from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Esquema de la Cartera, en su propia base de datos (NFR-08). El dinero vive en `transfers` y
 * `entries`: un libro de doble entrada que solo admite altas. Las migraciones añaden disparadores
 * que rechazan cualquier cambio o borrado y que exigen que los apuntes de cada asiento sumen cero.
 */
export const wallet = pgSchema('wallet');

const at = (name: string) => timestamp(name, { withTimezone: true });

/**
 * Cuentas del sistema. `exterior` es el resto del mundo: de ahí vienen las recargas. `comercios`
 * guarda lo cobrado por los pilares hasta que se liquida a cada comercio (COM-29) y `comisiones`,
 * lo que LUMEN gana con ello; `sin-titular`, lo que se devuelve a quien ya cerró la suya.
 */
export type SystemAccount = 'exterior' | 'comercios' | 'comisiones' | 'sin-titular';

/** Tipos de asiento: los que ve una persona y la comisión, que va entre dos cuentas del sistema. */
export type TransferKind = MovementKind | 'comision';

export const accounts = wallet.table('accounts', {
  id: uuid('id').primaryKey(),
  /** Titular; vacío en las cuentas del sistema. */
  ownerId: uuid('owner_id').unique(),
  system: text('system').$type<SystemAccount>().unique(),
  iban: text('iban').unique(),
  /** Referencia de la cuenta en la entidad socia. */
  providerRef: text('provider_ref').notNull(),
  address: text('address'),
  employment: text('employment').$type<EmploymentStatus>(),
  openedAt: at('opened_at').notNull(),
  closedAt: at('closed_at'),
});

/** Un asiento: dinero que sale de una cuenta y entra en otra. Nunca se edita. */
export const transfers = wallet.table(
  'transfers',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').$type<TransferKind>().notNull(),
    /** Cuenta de usuario que ordena la operación. */
    initiatorId: uuid('initiator_id').notNull(),
    /** Clave de la operación: repetirla devuelve el mismo asiento. */
    idempotencyKey: uuid('idempotency_key').notNull(),
    debitAccountId: uuid('debit_account_id')
      .notNull()
      .references(() => accounts.id),
    creditAccountId: uuid('credit_account_id')
      .notNull()
      .references(() => accounts.id),
    /** Céntimos enteros de euro, siempre positivos. */
    amountCents: integer('amount_cents').notNull(),
    /** De una compra o su devolución, lo que cuenta para el cashback si no es todo (BAN-21). */
    rewardCents: integer('reward_cents'),
    concept: text('concept').notNull(),
    source: text('source').$type<TopupSource>(),
    /** Referencia de la operación en la entidad socia. */
    providerRef: text('provider_ref').notNull(),
    /** Tarjeta con la que se pagó, en las compras. */
    cardId: uuid('card_id'),
    /** Cobro que devuelve este asiento, en los reembolsos. */
    refundOf: uuid('refund_of'),
    /**
     * De qué sale la operación, puesto por el servidor (`comida`, `peticion:<id>`, `evento:<id>`…).
     * Con la clave identifica el asiento: la misma clave desde otro sitio es otra operación.
     */
    origin: text('origin'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('transfers_card_idx').on(t.cardId, t.createdAt),
    index('transfers_refund_idx').on(t.refundOf),
    uniqueIndex('transfers_idempotency_idx').on(t.initiatorId, t.idempotencyKey),
    index('transfers_debit_idx').on(t.debitAccountId, t.id),
    index('transfers_credit_idx').on(t.creditAccountId, t.id),
    // Las sumas del cashback, que se hacen con la cuenta bloqueada.
    index('transfers_purchase_idx')
      .on(t.debitAccountId, t.id, t.amountCents, t.origin)
      .where(sql`${t.kind} = 'compra'`),
    index('transfers_cashback_idx')
      .on(t.creditAccountId, t.amountCents)
      .where(sql`${t.kind} = 'cashback'`),
    check('transfers_amount_positive', sql`${t.amountCents} > 0`),
    check('transfers_two_accounts', sql`${t.debitAccountId} <> ${t.creditAccountId}`),
  ],
);

/** Los dos apuntes de cada asiento: negativo en la cuenta que paga y positivo en la que cobra. */
export const entries = wallet.table(
  'entries',
  {
    transferId: uuid('transfer_id')
      .notNull()
      .references(() => transfers.id),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    amountCents: integer('amount_cents').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.transferId, t.accountId] }),
    index('entries_account_idx').on(t.accountId, t.createdAt, t.amountCents),
  ],
);

/** Peticiones de dinero entre personas (BAN-09). */
export const requests = wallet.table(
  'requests',
  {
    id: uuid('id').primaryKey(),
    requesterId: uuid('requester_id').notNull(),
    payerId: uuid('payer_id').notNull(),
    amountCents: integer('amount_cents').notNull(),
    concept: text('concept').notNull(),
    status: text('status').$type<MoneyRequestStatus>().notNull(),
    /** Asiento con el que se pagó. */
    transferId: uuid('transfer_id').references(() => transfers.id),
    /** Gasto dividido del que sale la petición (BAN-12). */
    splitId: uuid('split_id'),
    /** Clave de la operación: repetirla devuelve la misma petición. */
    operationKey: uuid('operation_key'),
    createdAt: at('created_at').notNull(),
    resolvedAt: at('resolved_at'),
  },
  (t) => [
    index('requests_payer_idx').on(t.payerId, t.status),
    index('requests_requester_idx').on(t.requesterId, t.id),
    index('requests_split_idx').on(t.splitId),
    uniqueIndex('requests_operation_idx').on(t.requesterId, t.operationKey),
    check('requests_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

/**
 * Huchas (BAN-13). Cada una es una cuenta más del libro, sin titular directo: su `id` es el de su
 * fila en `accounts` y el dinero entra y sale con asientos, como en cualquier otra cuenta.
 */
export const pots = wallet.table(
  'pots',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => accounts.id),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    goalCents: integer('goal_cents'),
    /** Clave con la que se creó: repetirla devuelve la misma hucha. */
    operationKey: uuid('operation_key'),
    createdAt: at('created_at').notNull(),
    closedAt: at('closed_at'),
  },
  (t) => [
    index('pots_owner_idx').on(t.ownerId),
    uniqueIndex('pots_operation_idx').on(t.ownerId, t.operationKey),
  ],
);

/**
 * Tarjetas (BAN-03 a BAN-06). Aquí solo viven las cuatro últimas cifras y los controles: el número
 * completo y el código de seguridad se quedan en la entidad socia.
 */
export const cards = wallet.table(
  'cards',
  {
    id: uuid('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    ownerId: uuid('owner_id').notNull(),
    kind: text('kind').$type<CardKind>().notNull(),
    status: text('status').$type<CardStatus>().notNull(),
    last4: text('last4').notNull(),
    /** Caducidad, `MM/AA`. */
    expiry: text('expiry').notNull(),
    providerRef: text('provider_ref').notNull(),
    /** Solo en la tarjeta física: nombre impreso y dirección de envío. */
    nameOnCard: text('name_on_card'),
    shippingAddress: text('shipping_address'),
    online: boolean('online').notNull(),
    contactless: boolean('contactless').notNull(),
    abroad: boolean('abroad').notNull(),
    atm: boolean('atm').notNull(),
    monthlyLimitCents: integer('monthly_limit_cents').notNull(),
    blockedCategories: text('blocked_categories').array().$type<CardCategory[]>().notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('cards_owner_idx').on(t.ownerId),
    check('cards_limit_not_negative', sql`${t.monthlyLimitCents} >= 0`),
  ],
);

/** Compras rechazadas (BAN-06): no hay asiento, pero la persona tiene que poder verlas. */
export const cardDeclines = wallet.table(
  'card_declines',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    cardId: uuid('card_id')
      .notNull()
      .references(() => cards.id),
    merchant: text('merchant').notNull(),
    amountCents: integer('amount_cents').notNull(),
    channel: text('channel').$type<CardChannel>().notNull(),
    reason: text('reason').$type<CardDeclineReason>().notNull(),
    /** Clave de la compra: reintentarla no apunta otro rechazo. */
    operationKey: uuid('operation_key'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('card_declines_card_idx').on(t.cardId, t.id),
    index('card_declines_owner_idx').on(t.ownerId, t.id),
    uniqueIndex('card_declines_operation_idx').on(t.ownerId, t.operationKey),
  ],
);

/** Beneficiario de una transferencia a un IBAN (BAN-10); el dinero está en su asiento. */
export const sepaTransfers = wallet.table(
  'sepa_transfers',
  {
    transferId: uuid('transfer_id')
      .primaryKey()
      .references(() => transfers.id),
    ownerId: uuid('owner_id').notNull(),
    iban: text('iban').notNull(),
    beneficiary: text('beneficiary').notNull(),
    concept: text('concept').notNull(),
    instant: boolean('instant').notNull(),
  },
  (t) => [index('sepa_transfers_owner_idx').on(t.ownerId, t.transferId)],
);

/** Gastos divididos (BAN-12): la cabecera; cada parte es una petición con su `splitId`. */
export const splits = wallet.table(
  'splits',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    concept: text('concept').notNull(),
    totalCents: integer('total_cents').notNull(),
    shareCents: integer('share_cents').notNull(),
    operationKey: uuid('operation_key'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    index('splits_owner_idx').on(t.ownerId, t.id),
    uniqueIndex('splits_operation_idx').on(t.ownerId, t.operationKey),
  ],
);

/** Comercios cuyos cobros con tarjeta rechaza cada persona (BAN-07). */
export const merchantBlocks = wallet.table(
  'merchant_blocks',
  {
    ownerId: uuid('owner_id').notNull(),
    /** Forma normalizada del nombre al bloquearlo. Al comparar se vuelve a calcular. */
    key: text('key').notNull(),
    merchant: text('merchant').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.key] })],
);

/** Presupuesto mensual de gasto de cada persona (BAN-20). */
export const budgets = wallet.table('budgets', {
  ownerId: uuid('owner_id').primaryKey(),
  limitCents: integer('limit_cents').notNull(),
});

/** Pagos programados a otra persona (BAN-40): con fecha o periódicos. */
export const scheduledPayments = wallet.table(
  'scheduled_payments',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    payeeId: uuid('payee_id').notNull(),
    amountCents: integer('amount_cents').notNull(),
    concept: text('concept').notNull(),
    every: text('every').$type<SchedulePeriod>().notNull(),
    /** Día del próximo pago, `AAAA-MM-DD`. */
    nextOn: text('next_on').notNull(),
    /** Clave del próximo pago: si el proceso se corta tras pagar, el reintento no paga otra vez. */
    runKey: uuid('run_key').notNull(),
    /** Día del mes en que se pidió: un pago del 31 vuelve al 31 después de febrero. */
    anchorDay: integer('anchor_day').notNull(),
    /** Clave con la que se programó: repetirla devuelve el mismo pago programado. */
    operationKey: uuid('operation_key'),
    /** Cuándo falló el último intento; vacío si salió bien. */
    failedAt: at('failed_at'),
    createdAt: at('created_at').notNull(),
    endedAt: at('ended_at'),
  },
  (t) => [
    index('scheduled_owner_idx').on(t.ownerId, t.id),
    uniqueIndex('scheduled_operation_idx').on(t.ownerId, t.operationKey),
    index('scheduled_due_idx')
      .on(t.nextOn)
      .where(sql`${t.endedAt} is null`),
    check('scheduled_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

/** Reclamaciones de cargos de tarjeta (BAN-33): una por cargo. */
export const disputes = wallet.table(
  'disputes',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    transferId: uuid('transfer_id')
      .notNull()
      .unique()
      .references(() => transfers.id),
    reason: text('reason').$type<DisputeReason>().notNull(),
    details: text('details').notNull(),
    status: text('status').$type<DisputeStatus>().notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('disputes_owner_idx').on(t.ownerId, t.id)],
);

/**
 * Cobros que dieron su cashback antes de D-205: ya no se escribe, y lo pendiente sale del libro. Se
 * conserva por si hay que volver a la versión anterior.
 */
export const cashbackClaims = wallet.table('cashback_claims', {
  chargeId: uuid('charge_id')
    .primaryKey()
    .references(() => transfers.id),
  ownerId: uuid('owner_id').notNull(),
  /** Asiento con el que se abonó. */
  claimKey: uuid('claim_key').notNull(),
});

/** Envíos parados por sospecha de fraude (BAN-32), hasta `until` o hasta que la persona confirme. */
export const paymentHolds = wallet.table('payment_holds', {
  ownerId: uuid('owner_id').primaryKey(),
  until: at('until').notNull(),
  createdAt: at('created_at').notNull(),
  /** Cuándo dijo la persona «he sido yo»: lo pagado antes ya no cuenta para la regla. */
  clearedAt: at('cleared_at'),
});

/** Llamadas que el equipo de LUMEN anuncia antes de hacerlas (BAN-31). */
export const staffCalls = wallet.table('staff_calls', {
  ownerId: uuid('owner_id').primaryKey(),
  startedAt: at('started_at').notNull(),
  until: at('until').notNull(),
});

/** Permisos para pasar recibos a una cuenta (BAN-39): uno por empresa. */
export const mandates = wallet.table(
  'mandates',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    creditor: text('creditor').notNull(),
    allowed: boolean('allowed').notNull().default(true),
    createdAt: at('created_at').notNull(),
  },
  (t) => [uniqueIndex('mandates_owner_creditor_idx').on(t.ownerId, t.creditor)],
);

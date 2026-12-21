import type {
  EmploymentStatus,
  MoneyRequestStatus,
  MovementKind,
  TopupSource,
} from '@lumen/contracts';
import { sql } from 'drizzle-orm';
import {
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

/** Cuentas del sistema. `exterior` es el resto del mundo: de ahí vienen las recargas. */
export type SystemAccount = 'exterior';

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
    kind: text('kind').$type<MovementKind>().notNull(),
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
    concept: text('concept').notNull(),
    source: text('source').$type<TopupSource>(),
    /** Referencia de la operación en la entidad socia. */
    providerRef: text('provider_ref').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('transfers_idempotency_idx').on(t.initiatorId, t.idempotencyKey),
    index('transfers_debit_idx').on(t.debitAccountId, t.id),
    index('transfers_credit_idx').on(t.creditAccountId, t.id),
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
    index('entries_account_idx').on(t.accountId, t.createdAt),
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
    createdAt: at('created_at').notNull(),
    resolvedAt: at('resolved_at'),
  },
  (t) => [
    index('requests_payer_idx').on(t.payerId, t.status),
    index('requests_requester_idx').on(t.requesterId, t.id),
    check('requests_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

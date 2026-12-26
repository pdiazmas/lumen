import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { WalletContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta que no salen en ninguna lista de Banco, y de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  cards: [s.cards, s.cards.ownerId],
  cardDeclines: [s.cardDeclines, s.cardDeclines.ownerId],
  bankTransfers: [s.sepaTransfers, s.sepaTransfers.ownerId],
  splits: [s.splits, s.splits.ownerId],
  blockedMerchants: [s.merchantBlocks, s.merchantBlocks.ownerId],
  budget: [s.budgets, s.budgets.ownerId],
  scheduledPayments: [s.scheduledPayments, s.scheduledPayments.ownerId],
  disputes: [s.disputes, s.disputes.ownerId],
  paymentHolds: [s.paymentHolds, s.paymentHolds.ownerId],
  announcedCalls: [s.staffCalls, s.staffCalls.ownerId],
  directDebitMandates: [s.mandates, s.mandates.ownerId],
};

export const WALLET_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    ...['accounts', 'transfers', 'requests', 'pots'],
  ],
  omitted: {
    entries: 'los dos apuntes de cada movimiento, que ya va entero',
    cashback_claims: 'ya no se usa: el cashback abonado va en los movimientos',
  },
};

export const exportWalletRows = (ctx: WalletContext, accountId: string) =>
  collectExport(OWN, ([table, owner]) => ctx.db.select().from(table).where(eq(owner, accountId)));

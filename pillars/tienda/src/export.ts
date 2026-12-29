import { collectExport, type CopyCoverage } from '@lumen/contracts';
import { and, eq, getTableName, isNotNull, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { TiendaContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta y de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  purchases: [s.purchases, s.purchases.buyerId],
  card_payments: [s.cardPayments, s.cardPayments.buyerId],
  seller_accounts: [s.sellerAccounts, s.sellerAccounts.ownerId],
  photos: [s.photos, s.photos.ownerId],
  reviews: [s.reviews, s.reviews.authorId],
  reports: [s.reports, s.reports.reporterId],
};

export const TIENDA_COPY: CopyCoverage = {
  included: [
    ...Object.values(OWN).map(([table]) => getTableName(table)),
    ...['orders', 'order_items', 'saved', 'shops', 'products', 'variants'],
  ],
  omitted: {},
};

/** Lo que las listas de la app no enseñan: devoluciones con su texto, denuncias y ventas. */
export async function exportTiendaRows({ db }: TiendaContext, accountId: string) {
  const { orders, orderItems } = s;
  const [returns, fromAds, sales, rows] = await Promise.all([
    db
      .select({
        orderId: orders.id,
        text: orders.returnText,
        photos: orders.claimPhotoIds,
        askedAt: orders.returnAskedAt,
        returnedAt: orders.returnedAt,
      })
      .from(orders)
      .where(and(eq(orders.buyerId, accountId), isNotNull(orders.returnAskedAt))),
    // Lo que se compró tras abrir un anuncio en Reels.
    db
      .select({ orderId: orders.id, name: orderItems.name, adId: orderItems.adId })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(eq(orders.buyerId, accountId), isNotNull(orderItems.adId))),
    // De lo vendido, sin nada de quien compró: sus datos son suyos.
    db
      .select({
        orderId: orders.id,
        subtotalCents: orders.subtotalCents,
        shippingCents: orders.shippingCents,
        commissionCents: orders.commissionCents,
        adCommissionCents: orders.adCommissionCents,
        tracking: orders.tracking,
        createdAt: orders.createdAt,
        shippedAt: orders.shippedAt,
        deliveredAt: orders.deliveredAt,
        cancelledAt: orders.cancelledAt,
        returnedAt: orders.returnedAt,
        cancelledBy: orders.cancelledBy,
        returnedBy: orders.returnedBy,
        decidedAt: orders.decidedAt,
        /** Lo que contestó LUMEN a las dos partes. */
        decisionText: orders.decisionText,
        paidAt: sql<Date | null>`case when ${orders.payoutId} is not null then ${orders.settledAt} end`,
        returnAddress: orders.returnAddress,
        /** Lo que escribió esta persona al no estar de acuerdo. */
        disputeText: orders.disputeText,
        items: sql<{ name: string; variant: string; quantity: number; unitPriceCents: number }[]>`(
          select json_agg(json_build_object('name', ${orderItems.name}, 'variant', ${orderItems.variantName},
            'quantity', ${orderItems.quantity}, 'unitPriceCents', ${orderItems.unitPriceCents}))
          from ${orderItems} where ${orderItems.orderId} = ${orders.id})`,
      })
      .from(orders)
      .where(eq(orders.sellerId, accountId)),
    collectExport(OWN, ([table, owner]) => db.select().from(table).where(eq(owner, accountId))),
  ]);
  return { ...rows, returns, fromAds, sales };
}

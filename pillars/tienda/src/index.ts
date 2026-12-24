import { eq } from 'drizzle-orm';
import { CatalogService } from './catalog';
import { tiendaCenterSource } from './center';
import type { TiendaContext } from './context';
import { TiendaModeration } from './moderation';
import { ShopOrderService } from './orders';
import { PhotoService } from './photos';
import { ProductReviewService } from './reviews';
import { photos as photoRows, reports, reviews, saved } from './schema';
import { SellerService } from './seller';

export * from './context';
export type { AdsOfProducts } from './orders';
export type { ReportedKind } from './moderation';
export * as tiendaSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `tienda`. */
export const TIENDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Tienda (TIE): productos con envío, compras pagadas con la Cartera y quien los vende. */
export function createTienda(ctx: TiendaContext) {
  const catalog = new CatalogService(ctx);
  const photos = new PhotoService(ctx);
  const orders = new ShopOrderService(ctx, catalog);
  const seller = new SellerService(ctx, catalog, orders, photos);
  const moderation = new TiendaModeration(ctx);
  const opinions = new ProductReviewService(ctx);
  return {
    ctx,
    catalog,
    photos,
    orders,
    seller,
    reviews: opinions,
    moderation,
    center: tiendaCenterSource(ctx),
    /** Plazos, devoluciones e ingresos pendientes. Se llama cada hora desde el servidor. */
    settle: () => orders.settle(),
    /** Pagos cortados antes de ser pedido. Se llama cada pocos minutos: es dinero de alguien. */
    settleAttempts: () => orders.settleAttempts(),
    purgeUnusedPhotos: () => photos.purgeUnused(),

    /** Copia de los datos de la Tienda de una cuenta (NUC-13). */
    async exportAccount(accountId: string) {
      const [history, own, sales, uploads, filed, written, liked] = await Promise.all([
        orders.everyBought(accountId),
        seller.panel(accountId),
        seller.everySold(accountId),
        ctx.db.select().from(photoRows).where(eq(photoRows.ownerId, accountId)),
        ctx.db.select().from(reports).where(eq(reports.reporterId, accountId)),
        ctx.db.select().from(reviews).where(eq(reviews.authorId, accountId)),
        ctx.db.select().from(saved).where(eq(saved.accountId, accountId)),
      ]);
      if (
        !own.shop &&
        ![history, sales, uploads, filed, written, liked].some((part) => part.length)
      )
        return null;
      return {
        orders: history,
        saved: liked.map((row) => row.productId),
        reviews: written.map(({ productId, stars, text, updatedAt }) => ({
          productId,
          stars,
          text,
          updatedAt: updatedAt.toISOString(),
        })),
        reports: filed.map(({ productId, reviewId, shopId, reason, text, createdAt }) => ({
          productId,
          reviewId,
          shopId,
          reason,
          text,
          createdAt: createdAt.toISOString(),
        })),
        photos: uploads.map(({ id, createdAt }) => ({ id, createdAt: createdAt.toISOString() })),
        shop: own.shop && {
          ...own.shop,
          returnAddress: own.returnAddress,
          products: own.products,
        },
        // Sin quién compró ni a dónde se envió: son datos de otras personas.
        sales,
      };
    },

    assertSettled: (accountId: string) => orders.assertSettled(accountId),

    /** Baja de la cuenta (NUC-14). Quedan los pedidos, sin datos de entrega, para la otra parte. */
    async purgeAccount(accountId: string): Promise<void> {
      await seller.purge(accountId);
      await orders.purge(accountId);
      await photos.purge(accountId);
      await moderation.purge(accountId);
      await ctx.db.delete(reviews).where(eq(reviews.authorId, accountId));
      await ctx.db.delete(saved).where(eq(saved.accountId, accountId));
    },
  };
}

export type Tienda = ReturnType<typeof createTienda>;

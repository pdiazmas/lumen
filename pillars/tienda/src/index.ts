import { isEmptyCopy } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import { CatalogService } from './catalog';
import { tiendaCenterSource } from './center';
import type { TiendaContext } from './context';
import { exportTiendaRows } from './export';
import { TiendaModeration } from './moderation';
import { ShopOrderService } from './orders';
import { PhotoService } from './photos';
import { ProductReviewService } from './reviews';
import { reviews, saved, sellerAccounts } from './schema';
import { SellerService } from './seller';

export * from './cards';
export * from './context';
export { FakeCardProcessor } from './fake-cards';
export type { AdsOfProducts } from './orders';
export type { ReportedKind } from './moderation';
export { TIENDA_COPY } from './export';
export * as tiendaSchema from './schema';

/** Carpeta con las migraciones SQL del esquema `tienda`. */
export const TIENDA_MIGRATIONS = `${__dirname}/../drizzle`;

/** Pilar Tienda (TIE): productos con envío, compras pagadas con la Cartera y quien los vende. */
export function createTienda(ctx: TiendaContext) {
  const catalog = new CatalogService(ctx);
  const photos = new PhotoService(ctx);
  const orders = new ShopOrderService(ctx, catalog, photos);
  const seller = new SellerService(ctx, catalog, orders, photos);
  const moderation = new TiendaModeration(ctx, catalog, photos, orders);
  const opinions = new ProductReviewService(ctx);
  return {
    ctx,
    catalog,
    photos,
    orders,
    seller,
    reviews: opinions,
    moderation,
    /** Solo en la edición sin Banco. */
    cards: ctx.cards,
    center: tiendaCenterSource(ctx),
    /** Plazos, devoluciones e ingresos pendientes. Se llama cada hora desde el servidor. */
    settle: () => orders.settle(),
    /** Tarjetas autorizadas o a medias con las que no se llegó a comprar. */
    releaseCards: async () => ctx.cards?.release(),
    /** Fotos que ya no usa nadie ni guarda una denuncia. */
    purgeUnusedPhotos: () => photos.purgeUnused(),

    /** Copia de los datos de la Tienda de una cuenta (NUC-13). */
    async exportAccount(accountId: string) {
      const [history, own, rows, liked] = await Promise.all([
        orders.everyBought(accountId),
        seller.panel(accountId),
        exportTiendaRows(ctx, accountId),
        ctx.db.select().from(saved).where(eq(saved.accountId, accountId)),
      ]);
      const copy = {
        ...rows,
        orders: history,
        saved: liked.map((row) => row.productId),
        shop: own.shop && {
          ...own.shop,
          returnAddress: own.returnAddress,
          products: own.products,
        },
      };
      return isEmptyCopy(copy) ? null : copy;
    },

    assertSettled: (accountId: string) => orders.assertSettled(accountId),

    /** Baja de la cuenta (NUC-14). Quedan los pedidos, sin datos de entrega, para la otra parte. */
    async purgeAccount(accountId: string): Promise<void> {
      await seller.purge(accountId);
      await orders.purge(accountId);
      await photos.purge(accountId);
      await moderation.purge(accountId);
      await ctx.db.delete(sellerAccounts).where(eq(sellerAccounts.ownerId, accountId));
      await ctx.db.delete(reviews).where(eq(reviews.authorId, accountId));
      await ctx.db.delete(saved).where(eq(saved.accountId, accountId));
    },
  };
}

export type Tienda = ReturnType<typeof createTienda>;

import { eq } from 'drizzle-orm';
import { CatalogService } from './catalog';
import { tiendaCenterSource } from './center';
import type { TiendaContext } from './context';
import { TiendaModeration } from './moderation';
import { ShopOrderService } from './orders';
import { PhotoService } from './photos';
import { ProductReviewService } from './reviews';
import { reviews, saved } from './schema';
import { SellerService } from './seller';

export * from './context';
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
    purgeUnusedPhotos: () => photos.purgeUnused(),

    /** Copia de los datos de la Tienda de una cuenta (NUC-13). */
    async exportAccount(accountId: string) {
      const [history, own, written, liked] = await Promise.all([
        orders.list(accountId),
        seller.panel(accountId),
        ctx.db.select().from(reviews).where(eq(reviews.authorId, accountId)),
        ctx.db.select().from(saved).where(eq(saved.accountId, accountId)),
      ]);
      if (!own.shop && ![history, written, liked].some((part) => part.length)) return null;
      return {
        orders: history,
        saved: liked.map((row) => row.productId),
        reviews: written.map(({ productId, stars, text }) => ({ productId, stars, text })),
        // Sin los pedidos recibidos: llevan datos de otras personas.
        shop: own.shop && { ...own.shop, products: own.products },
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

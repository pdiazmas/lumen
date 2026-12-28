import {
  eachOrFail,
  FILES_AT_ONCE,
  LumenError,
  putFiles,
  type ProductPhoto,
  type OpenedMedia,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { cleanPhoto, thumbnail } from '@lumen/media';
import {
  and,
  arrayContains,
  arrayOverlaps,
  eq,
  exists,
  inArray,
  isNotNull,
  lt,
  ne,
  not,
  or,
  sql,
} from 'drizzle-orm';
import { Readable } from 'node:stream';
import type { TiendaContext } from './context';
import { orderItems, orders, photos, products, reports, shops } from './schema';
import { DAY_MS } from './status';

/** Subidas que puede tener sin poner en ningún producto ni reclamación. */
const LOOSE_MAX = 60;
const smallKey = (objectKey: string) => `${objectKey}-s`;

/** De quien ya no está: nadie puede tener este identificador. */
const NOBODY = '00000000-0000-0000-0000-000000000000';
const UNREPORTED = sql`not exists (select 1 from ${reports} where ${reports.photoIds} @> array[${photos.id}])`;
/** Ni en un producto, ni en un pedido, ni como prueba de una reclamación o de una denuncia. */
const UNUSED = and(
  sql`not exists (select 1 from ${products} where ${products.photoIds} @> array[${photos.id}])`,
  sql`not exists (select 1 from ${orderItems} where ${orderItems.photoId} = ${photos.id})`,
  sql`not exists (select 1 from ${orders} where ${orders.claimPhotoIds} @> array[${photos.id}])`,
  UNREPORTED,
);

/** Moderación ha retirado el producto o su tienda entera. */
const HIDDEN = sql<boolean>`(${products.removedAt} is not null or ${shops.removedAt} is not null)`;

/** Fotos de los productos, recodificadas sin metadatos (SEC-31). */
export class PhotoService {
  constructor(private readonly ctx: TiendaContext) {}

  async upload(ownerId: string, body: Readable): Promise<ProductPhoto> {
    await this.assertRoom(ownerId);
    const { data } = await cleanPhoto(body);
    const small = await thumbnail(data);
    const id = uuidv7();
    const objectKey = `tienda/${id}`;
    await this.ctx.db.insert(photos).values({
      id,
      ownerId,
      objectKey,
      bytes: data.length,
      smallBytes: small.length,
      createdAt: this.ctx.clock.now(),
    });
    const file = (key: string, bytes: Buffer) => ({
      key,
      body: Readable.from([bytes]),
      maxBytes: bytes.length,
    });
    await putFiles(this.ctx.blobs, [file(objectKey, data), file(smallKey(objectKey), small)], () =>
      this.ctx.db.select().from(photos).where(eq(photos.id, id)),
    );
    return { id };
  }

  /**
   * Solo sube fotos quien tiene su tienda abierta o ha comprado algo de lo que pueda reclamar, y sin
   * acumularlas: no es un almacén.
   */
  private async assertRoom(ownerId: string): Promise<void> {
    const [shop, bought] = await Promise.all([
      this.ctx.db.$count(shops, eq(shops.ownerId, ownerId)),
      this.ctx.db.$count(orders, and(eq(orders.buyerId, ownerId), isNotNull(orders.shippedAt))),
    ]);
    if (!shop && !bought) throw new LumenError('FORBIDDEN');
    const loose = await this.ctx.db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.ownerId, ownerId), UNUSED))
      .limit(LOOSE_MAX);
    if (loose.length >= LOOSE_MAX) throw new LumenError('RATE_LIMITED');
  }

  /**
   * La ve quien la subió y, puesta en un producto que no se ha retirado, cualquiera con cuenta. La de
   * una reclamación, además, la tienda que tiene que contestarla. Con `small`, la versión para listas,
   * si la tiene.
   */
  async open(viewerId: string, id: string, small = false): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(photos).where(eq(photos.id, id));
    const allowed =
      row?.ownerId === viewerId || (await this.published(id)) || (await this.claimed(id, viewerId));
    if (!row || !allowed) throw new LumenError('NOT_FOUND');
    return this.file(row, small);
  }

  /** Está en una reclamación de un pedido que vendió esa persona. */
  private async claimed(id: string, sellerId: string): Promise<boolean> {
    const own = and(eq(orders.sellerId, sellerId), arrayContains(orders.claimPhotoIds, [id]));
    return !!(await this.ctx.db.$count(orders, own));
  }

  /** Cualquiera, publicada o no: la enseña el panel a quien revisa una denuncia (TRV-22). */
  async openAny(id: string): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(photos).where(eq(photos.id, id));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.file(row, false);
  }

  private async file(row: typeof photos.$inferSelect, small: boolean): Promise<OpenedMedia> {
    const reduced = small && row.smallBytes;
    return {
      stream: await this.ctx.blobs.get(reduced ? smallKey(row.objectKey) : row.objectKey),
      contentType: 'image/jpeg',
      size: reduced || row.bytes,
      range: null,
    };
  }

  private async published(id: string): Promise<boolean> {
    const uses = await this.ctx.db
      .select({ hidden: HIDDEN })
      .from(products)
      .innerJoin(shops, eq(shops.id, products.shopId))
      .where(arrayContains(products.photoIds, [id]));
    if (uses.length) return uses.some((use) => !use.hidden);
    // Ya no está en la ficha, pero sí en un pedido de cuando estaba.
    const ordered = await this.ctx.db
      .selectDistinct({ hidden: HIDDEN })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .innerJoin(shops, eq(shops.id, products.shopId))
      .where(eq(orderItems.photoId, id));
    return !!ordered.length && !ordered.some((use) => use.hidden);
  }

  /** Las ha subido todas esa persona. */
  async assertOwn(ownerId: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const own = and(eq(photos.ownerId, ownerId), inArray(photos.id, ids));
    if ((await this.ctx.db.$count(photos, own)) !== new Set(ids).size)
      throw new LumenError('VALIDATION_FAILED');
  }

  /** Solo se publica con fotos propias, y no con las de un producto que ha retirado moderación. */
  async requireOwn(ownerId: string, ids: string[], productId: string): Promise<void> {
    await this.assertOwn(ownerId, ids);
    const [banned] = await this.ctx.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          isNotNull(products.removedAt),
          ne(products.id, productId),
          // También las que tuvo antes: las que se vendieron con él y las que se denunciaron.
          or(
            arrayOverlaps(products.photoIds, ids),
            exists(
              this.ctx.db
                .select({ id: orderItems.photoId })
                .from(orderItems)
                .where(
                  and(eq(orderItems.productId, products.id), inArray(orderItems.photoId, ids)),
                ),
            ),
            exists(
              this.ctx.db
                .select({ id: reports.id })
                .from(reports)
                .where(
                  and(eq(reports.productId, products.id), arrayOverlaps(reports.photoIds, ids)),
                ),
            ),
          ),
        ),
      )
      .limit(1);
    if (banned) throw new LumenError('FORBIDDEN');
  }

  /** Subidas de hace más de un día que no se han puesto en ningún producto ni reclamación. */
  async purgeUnused(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - DAY_MS);
    return this.drop(
      await this.ctx.db
        .select()
        .from(photos)
        .where(and(lt(photos.createdAt, before), UNUSED)),
    );
  }

  /** Baja: se borran las suyas, menos las que otras personas ven en su pedido o han denunciado. */
  async purge(ownerId: string): Promise<void> {
    const sold = this.ctx.db
      .select({ id: orderItems.photoId })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(orders.sellerId, ownerId));
    await this.ctx.db
      .update(photos)
      .set({ ownerId: NOBODY })
      .where(and(eq(photos.ownerId, ownerId), or(inArray(photos.id, sold), not(UNREPORTED))));
    await this.drop(await this.ctx.db.select().from(photos).where(eq(photos.ownerId, ownerId)));
  }

  private drop(rows: (typeof photos.$inferSelect)[]): Promise<number> {
    return eachOrFail(
      rows,
      async ({ id, objectKey, smallBytes }) => {
        // Los archivos antes que su fila: si el almacén falla, aún se sabe cuáles son.
        await this.ctx.blobs.delete(objectKey);
        if (smallBytes) await this.ctx.blobs.delete(smallKey(objectKey));
        await this.ctx.db.delete(photos).where(eq(photos.id, id));
      },
      FILES_AT_ONCE,
    );
  }
}

import {
  eachOrFail,
  FILES_AT_ONCE,
  LumenError,
  putFiles,
  type ProductPhoto,
  type OpenedMedia,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { cleanPhoto } from '@lumen/media';
import { and, arrayContains, eq, inArray, lt, sql } from 'drizzle-orm';
import { Readable } from 'node:stream';
import type { TiendaContext } from './context';
import { orderItems, photos, products } from './schema';

const DAY_MS = 86_400_000;

/** Fotos de los productos, recodificadas sin metadatos (SEC-31). */
export class PhotoService {
  constructor(private readonly ctx: TiendaContext) {}

  async upload(ownerId: string, body: Readable): Promise<ProductPhoto> {
    const { data } = await cleanPhoto(body);
    const id = uuidv7();
    const objectKey = `tienda/${id}`;
    await this.ctx.db
      .insert(photos)
      .values({ id, ownerId, objectKey, bytes: data.length, createdAt: this.ctx.clock.now() });
    await putFiles(
      this.ctx.blobs,
      [{ key: objectKey, body: Readable.from([data]), maxBytes: data.length }],
      () => this.ctx.db.select().from(photos).where(eq(photos.id, id)),
    );
    return { id };
  }

  /** La ve quien la subió y, puesta en un producto que no se ha retirado, cualquiera con cuenta. */
  async open(viewerId: string, id: string): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(photos).where(eq(photos.id, id));
    if (!row || (row.ownerId !== viewerId && !(await this.published(id)))) {
      throw new LumenError('NOT_FOUND');
    }
    return {
      stream: await this.ctx.blobs.get(row.objectKey),
      contentType: 'image/jpeg',
      size: row.bytes,
      range: null,
    };
  }

  private async published(id: string): Promise<boolean> {
    const uses = await this.ctx.db
      .select({ removedAt: products.removedAt })
      .from(products)
      .where(arrayContains(products.photoIds, [id]));
    if (uses.length) return uses.some((use) => !use.removedAt);
    // Ya no está en la ficha, pero sí en un pedido de cuando estaba.
    const [ordered] = await this.ctx.db
      .select({ id: orderItems.orderId })
      .from(orderItems)
      .where(eq(orderItems.photoId, id))
      .limit(1);
    return !!ordered;
  }

  /** Solo se publica con fotos propias. */
  async requireOwn(ownerId: string, ids: string[]): Promise<void> {
    const rows = await this.ctx.db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.ownerId, ownerId), inArray(photos.id, ids)));
    if (rows.length !== new Set(ids).size) throw new LumenError('VALIDATION_FAILED');
  }

  /** Subidas de hace más de un día que no se han puesto en ningún producto. */
  async purgeUnused(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - DAY_MS);
    return this.drop(
      await this.ctx.db
        .select()
        .from(photos)
        .where(
          and(
            lt(photos.createdAt, before),
            sql`not exists (select 1 from ${products} where ${products.photoIds} @> array[${photos.id}])`,
            sql`not exists (select 1 from ${orderItems} where ${orderItems.photoId} = ${photos.id})`,
          ),
        ),
    );
  }

  /** Baja: se borran todas sus fotos, también las de lo que vendió. */
  async purge(ownerId: string): Promise<void> {
    await this.drop(await this.ctx.db.select().from(photos).where(eq(photos.ownerId, ownerId)));
  }

  private drop(rows: (typeof photos.$inferSelect)[]): Promise<number> {
    return eachOrFail(
      rows,
      async (row) => {
        // El archivo antes que su fila: si el almacén falla, aún se sabe cuál es.
        await this.ctx.blobs.delete(row.objectKey);
        await this.ctx.db.delete(photos).where(eq(photos.id, row.id));
      },
      FILES_AT_ONCE,
    );
  }
}

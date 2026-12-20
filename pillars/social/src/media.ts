import { LumenError, MAX_PHOTO_BYTES, type Media } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, isNotNull, isNull, lte, notInArray } from 'drizzle-orm';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { SocialContext } from './context';
import { media, profiles } from './schema';
import type { Visibility } from './visibility';

const MAX_SIDE = 2048;
const MAX_INPUT_PIXELS = 50_000_000;
const ACCEPTED = new Set(['jpeg', 'png', 'webp']);
const ORPHAN_MS = 24 * 3600_000;

async function readLimited(body: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new LumenError('PAYLOAD_TOO_LARGE');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Vuelve a codificar la foto: aplica la orientación, la limita a 2048 px y la guarda como JPEG sin
 * ningún metadato (ni ubicación ni cámara, SEC-31). Lo que no es una imagen válida se rechaza.
 */
async function clean(input: Buffer) {
  try {
    const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const { format } = await image.metadata();
    if (!format || !ACCEPTED.has(format)) throw new LumenError('VALIDATION_FAILED');
    return await image
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw error instanceof LumenError ? error : new LumenError('VALIDATION_FAILED');
  }
}

/** Fotos de publicaciones y de perfil (SOC-01, SOC-04). */
export class MediaService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  async upload(ownerId: string, body: Readable): Promise<Media> {
    const { data, info } = await clean(await readLimited(body, MAX_PHOTO_BYTES));
    const id = uuidv7();
    const objectKey = `social/media/${id}.jpg`;
    await this.ctx.blobs.put(objectKey, Readable.from([data]), data.length);
    await this.ctx.db.insert(media).values({
      id,
      ownerId,
      objectKey,
      width: info.width,
      height: info.height,
      createdAt: this.ctx.clock.now(),
    });
    return { id, width: info.width, height: info.height };
  }

  /** La foto de una publicación la ve quien ve la publicación; la de perfil, quien ve el perfil. */
  async open(viewerId: string, mediaId: string): Promise<Readable> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row || !(await this.allowed(viewerId, row))) throw new LumenError('NOT_FOUND');
    return this.ctx.blobs.get(row.objectKey);
  }

  /** Fotos propias aún sin usar, para publicarlas o ponerlas de perfil. */
  async unused(ownerId: string, ids: string[]): Promise<void> {
    const rows = await this.ctx.db
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.ownerId, ownerId), isNull(media.postId), isNull(media.storyId)));
    const free = new Set(rows.map((r) => r.id));
    if (!ids.every((id) => free.has(id))) throw new LumenError('VALIDATION_FAILED');
  }

  /** Borra las fotos que nadie usa desde hace un día. Se llama cada hora desde el servidor. */
  async purgeOrphans(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    const avatars = this.ctx.db
      .select({ id: profiles.photoMediaId })
      .from(profiles)
      .where(isNotNull(profiles.photoMediaId));
    const rows = await this.ctx.db
      .delete(media)
      .where(
        and(
          isNull(media.postId),
          isNull(media.storyId),
          lte(media.createdAt, before),
          notInArray(media.id, avatars),
        ),
      )
      .returning({ objectKey: media.objectKey });
    await this.deleteObjects(rows);
    return rows.length;
  }

  /** Quita del almacén las fotos de unas publicaciones ya borradas o de una cuenta. */
  async removeOwnedBy(ownerId: string): Promise<void> {
    const rows = await this.ctx.db
      .delete(media)
      .where(eq(media.ownerId, ownerId))
      .returning({ objectKey: media.objectKey });
    await this.deleteObjects(rows);
  }

  async deleteObjects(rows: { objectKey: string }[]): Promise<void> {
    for (const row of rows) await this.ctx.blobs.delete(row.objectKey);
  }

  private async allowed(viewerId: string, row: typeof media.$inferSelect): Promise<boolean> {
    if (row.ownerId === viewerId) return true;
    if (row.postId) return this.visibility.canSee(viewerId, row.ownerId);
    if (row.storyId) {
      return this.visibility.story(viewerId, row.storyId).then(
        () => true,
        () => false,
      );
    }
    const [avatar] = await this.ctx.db
      .select({ id: profiles.accountId })
      .from(profiles)
      .where(eq(profiles.photoMediaId, row.id));
    if (!avatar) return false;
    const [account] = await this.ctx.identity.profiles([avatar.id]);
    return !!account && !(await this.ctx.identity.isBlockedBetween(viewerId, avatar.id));
  }
}

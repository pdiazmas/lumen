import {
  LumenError,
  MAX_PHOTO_BYTES,
  MAX_VIDEO_BYTES,
  type Filter,
  type Media,
  type VideoDetails,
  type VideoUploadQuery,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, inArray, isNotNull, isNull, lte, notInArray } from 'drizzle-orm';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { ByteRange, SocialContext } from './context';
import { media, profiles } from './schema';
import { photoFilter, transcode } from './transcode';
import type { Visibility } from './visibility';

const MAX_SIDE = 2048;
const MAX_INPUT_PIXELS = 50_000_000;
const ACCEPTED = new Set(['jpeg', 'png', 'webp']);
const ORPHAN_MS = 24 * 3600_000;

type MediaRow = typeof media.$inferSelect;

export interface OpenedMedia {
  stream: Readable;
  contentType: string;
  size: number;
  /** El trozo servido, si se pidió uno válido. */
  range: ByteRange | null;
}

/** Recorta el trozo pedido al tamaño real; fuera de rango, null (se sirve entero). */
function clampRange(range: ByteRange, size: number): ByteRange | null {
  if (!size || range.start >= size || range.start > range.end) return null;
  return { start: range.start, end: Math.min(range.end, size - 1) };
}

/** Lo que la app ve de una foto o un vídeo. */
export const toMedia = (
  row: Pick<MediaRow, 'id' | 'kind' | 'width' | 'height' | 'durationMs' | 'subtitles' | 'overlay'>,
): Media => ({
  id: row.id,
  kind: row.kind,
  width: row.width,
  height: row.height,
  durationMs: row.durationMs,
  subtitles: row.subtitles,
  overlay: row.overlay,
});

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
async function clean(input: Buffer, filter: Filter) {
  try {
    const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const { format } = await image.metadata();
    if (!format || !ACCEPTED.has(format)) throw new LumenError('VALIDATION_FAILED');
    return await photoFilter(image.rotate(), filter)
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

  async upload(ownerId: string, body: Readable, filter: Filter = 'normal'): Promise<Media> {
    const { data, info } = await clean(await readLimited(body, MAX_PHOTO_BYTES), filter);
    const id = uuidv7();
    const objectKey = `social/media/${id}.jpg`;
    await this.ctx.blobs.put(objectKey, Readable.from([data]), data.length);
    const row = {
      id,
      ownerId,
      objectKey,
      width: info.width,
      height: info.height,
      bytes: data.length,
      createdAt: this.ctx.clock.now(),
    };
    await this.ctx.db.insert(media).values(row);
    return toMedia({ ...row, kind: 'foto', durationMs: null, subtitles: [], overlay: null });
  }

  /** Vídeo recortado, filtrado y recodificado sin metadatos (SOC-05, SOC-06, SEC-31). */
  async uploadVideo(ownerId: string, body: Readable, query: VideoUploadQuery): Promise<Media> {
    const id = uuidv7();
    const objectKey = `social/media/${id}.mp4`;
    const posterKey = `social/media/${id}.jpg`;
    const trim = { start: query.inicio, end: query.fin };
    return transcode(
      body,
      { maxBytes: MAX_VIDEO_BYTES, trim, filter: query.filtro },
      async (video) => {
        await this.ctx.blobs.put(objectKey, createReadStream(video.videoPath), video.bytes);
        await this.ctx.blobs.put(posterKey, createReadStream(video.posterPath), MAX_PHOTO_BYTES);
        const row = {
          id,
          ownerId,
          objectKey,
          posterKey,
          kind: 'video' as const,
          width: video.width,
          height: video.height,
          bytes: video.bytes,
          durationMs: video.durationMs,
          createdAt: this.ctx.clock.now(),
        };
        await this.ctx.db.insert(media).values(row);
        return toMedia({ ...row, subtitles: [], overlay: null });
      },
    );
  }

  /** Subtítulos y texto de un vídeo propio aún sin publicar. */
  async setDetails(ownerId: string, mediaId: string, details: VideoDetails): Promise<Media> {
    await this.unused(ownerId, [mediaId]);
    const [row] = await this.ctx.db
      .update(media)
      .set({ subtitles: details.subtitles, overlay: details.overlay })
      .where(and(eq(media.id, mediaId), eq(media.kind, 'video')))
      .returning();
    if (!row) throw new LumenError('VALIDATION_FAILED');
    return toMedia(row);
  }

  /**
   * La foto o el vídeo de una publicación lo ve quien ve la publicación; la de perfil, quien ve el
   * perfil. Los vídeos se sirven por trozos para poder avanzar sin bajarlos enteros.
   */
  async open(viewerId: string, mediaId: string, range?: ByteRange): Promise<OpenedMedia> {
    const row = await this.visible(viewerId, mediaId);
    const part = range && clampRange(range, row.bytes);
    return {
      stream: await this.ctx.blobs.get(row.objectKey, part ?? undefined),
      contentType: row.kind === 'video' ? 'video/mp4' : 'image/jpeg',
      size: row.bytes,
      range: part ?? null,
    };
  }

  /** Miniatura: la portada de un vídeo o la propia foto (para cuadrículas y destacadas). */
  async poster(viewerId: string, mediaId: string): Promise<Readable> {
    const row = await this.visible(viewerId, mediaId);
    return this.ctx.blobs.get(row.posterKey ?? row.objectKey);
  }

  /** Fotos propias aún sin usar, para publicarlas o ponerlas de perfil. */
  async unused(ownerId: string, ids: string[]): Promise<Pick<MediaRow, 'id' | 'kind'>[]> {
    const rows = await this.ctx.db
      .select({ id: media.id, kind: media.kind })
      .from(media)
      .where(
        and(
          eq(media.ownerId, ownerId),
          inArray(media.id, ids),
          isNull(media.postId),
          isNull(media.storyId),
        ),
      );
    const free = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => {
      const row = free.get(id);
      if (!row) throw new LumenError('VALIDATION_FAILED');
      return row;
    });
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
      .returning({ objectKey: media.objectKey, posterKey: media.posterKey });
    await this.deleteObjects(rows);
    return rows.length;
  }

  /** Quita del almacén las fotos de unas publicaciones ya borradas o de una cuenta. */
  async removeOwnedBy(ownerId: string): Promise<void> {
    const rows = await this.ctx.db
      .delete(media)
      .where(eq(media.ownerId, ownerId))
      .returning({ objectKey: media.objectKey, posterKey: media.posterKey });
    await this.deleteObjects(rows);
  }

  async deleteObjects(rows: { objectKey: string; posterKey?: string | null }[]): Promise<void> {
    for (const row of rows) {
      await this.ctx.blobs.delete(row.objectKey);
      if (row.posterKey) await this.ctx.blobs.delete(row.posterKey);
    }
  }

  private async visible(viewerId: string, mediaId: string): Promise<MediaRow> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row || !(await this.allowed(viewerId, row))) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async allowed(viewerId: string, row: MediaRow): Promise<boolean> {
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

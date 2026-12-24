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
import {
  clampRange,
  cleanPhoto,
  readLimited,
  thumbnail,
  transcodeVideo,
  type OpenedMedia,
} from '@lumen/media';
import { and, eq, inArray, isNotNull, isNull, lte, notInArray, type SQL } from 'drizzle-orm';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { ByteRange, SocialContext, SocialTx } from './context';
import { media, profiles } from './schema';
import type { Visibility } from './visibility';

const ORPHAN_MS = 24 * 3600_000;

type MediaRow = typeof media.$inferSelect;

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

/** Fotos de publicaciones y de perfil (SOC-01, SOC-04). */
export class MediaService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  async upload(ownerId: string, body: Readable, filter: Filter = 'normal'): Promise<Media> {
    const { data, info } = await cleanPhoto(await readLimited(body, MAX_PHOTO_BYTES), filter);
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
    return transcodeVideo(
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
    const part = clampRange(range, row.bytes);
    return {
      stream: await this.ctx.blobs.get(row.objectKey, part ?? undefined),
      contentType: row.kind === 'video' ? 'video/mp4' : 'image/jpeg',
      size: row.bytes,
      range: part,
    };
  }

  /**
   * La portada de un vídeo o la propia foto: en pequeño, para cuadrículas y caras, o entera. La
   * miniatura se crea la primera vez que alguien la pide y se queda guardada.
   */
  async poster(viewerId: string, mediaId: string, full = false): Promise<Readable> {
    const row = await this.visible(viewerId, mediaId);
    const source = row.posterKey ?? row.objectKey;
    if (full) return this.ctx.blobs.get(source);
    if (row.thumbKey) return this.ctx.blobs.get(row.thumbKey);
    const photo = await readLimited(await this.ctx.blobs.get(source), MAX_PHOTO_BYTES);
    const thumb = await thumbnail(photo);
    const thumbKey = `social/media/${row.id}.mini.jpg`;
    await this.ctx.blobs.put(thumbKey, Readable.from([thumb]), thumb.length);
    await this.ctx.db.update(media).set({ thumbKey }).where(eq(media.id, row.id));
    return Readable.from([thumb]);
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

  /**
   * Pone unas fotos propias en una publicación o una historia, en su orden. Si otra petición a la
   * vez ya las ha usado, no se publica nada: la transacción entera se deshace.
   */
  async claim(
    tx: SocialTx,
    ownerId: string,
    ids: string[],
    place: { postId: string } | { storyId: string },
  ): Promise<void> {
    for (const [position, id] of ids.entries()) {
      const claimed = await tx
        .update(media)
        .set({ ...place, position })
        .where(
          and(
            eq(media.id, id),
            eq(media.ownerId, ownerId),
            isNull(media.postId),
            isNull(media.storyId),
          ),
        )
        .returning({ id: media.id });
      if (!claimed.length) throw new LumenError('VALIDATION_FAILED');
    }
  }

  /**
   * La publicación propia que ya lleva exactamente esas fotos, si la hay: publicar otra vez lo
   * mismo (la respuesta se perdió y la app reintenta) devuelve esa en vez de fallar (ROB-61).
   */
  async publishedIn(ownerId: string, ids: string[]): Promise<string | null> {
    const rows = await this.ctx.db
      .select({ postId: media.postId })
      .from(media)
      .where(and(eq(media.ownerId, ownerId), inArray(media.id, ids)));
    const [postId] = new Set(rows.map((r) => r.postId));
    const same = rows.length === ids.length && rows.every((r) => r.postId === postId);
    return same && postId ? postId : null;
  }

  /** Borra las fotos que nadie usa desde hace un día. Se llama cada hora desde el servidor. */
  async purgeOrphans(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    const avatars = this.ctx.db
      .select({ id: profiles.photoMediaId })
      .from(profiles)
      .where(isNotNull(profiles.photoMediaId));
    return this.remove(
      and(
        isNull(media.postId),
        isNull(media.storyId),
        lte(media.createdAt, before),
        notInArray(media.id, avatars),
      ),
    );
  }

  /**
   * Borra fotos y vídeos: primero del almacén y después su fila. Si el almacén falla, la fila sigue
   * ahí, el error se ve y repetir la operación termina el trabajo.
   */
  async remove(where: SQL | undefined): Promise<number> {
    const rows = await this.ctx.db.select().from(media).where(where);
    for (const row of rows) {
      for (const key of [row.objectKey, row.posterKey, row.thumbKey]) {
        if (key) await this.ctx.blobs.delete(key);
      }
      await this.ctx.db.delete(media).where(eq(media.id, row.id));
    }
    return rows.length;
  }

  private async visible(viewerId: string, mediaId: string): Promise<MediaRow> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row || !(await this.allowed(viewerId, row))) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async allowed(viewerId: string, row: MediaRow): Promise<boolean> {
    if (row.ownerId === viewerId) return true;
    if (row.postId) {
      // Como la publicación: si está archivada o no se puede ver, sus fotos tampoco.
      return this.visibility.post(viewerId, row.postId).then(
        () => true,
        () => false,
      );
    }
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

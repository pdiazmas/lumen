import {
  LumenError,
  MAX_PHOTO_BYTES,
  MAX_VIDEO_BYTES,
  type Filter,
  type Media,
  type VideoDetails,
  type VideoUploadQuery,
  eachOrFail,
  FILES_AT_ONCE,
  putFiles,
  type OpenedMedia,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { clampRange, cleanPhoto, readLimited, thumbnail, transcodeVideo } from '@lumen/media';
import { and, eq, inArray, isNull, lte, notExists, sql } from 'drizzle-orm';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { ByteRange, SocialContext, SocialDb, SocialTx } from './context';
import { media, profiles, reports } from './schema';
import type { Visibility } from './visibility';

const ORPHAN_MS = 24 * 3600_000;

/** Lo denunciado espera a que moderación acabe, aunque su autora lo borre (TRV-22). */
const UNREPORTED = sql`not exists (select 1 from ${reports} where ${reports.mediaIds} @> array[${media.id}])`;

type MediaRow = typeof media.$inferSelect;

/** Lo que la app ve de una foto o un vídeo. */
export const toMedia = (
  row: Pick<
    MediaRow,
    'id' | 'kind' | 'width' | 'height' | 'durationMs' | 'subtitles' | 'overlay'
  > & {
    alt?: string | null;
  },
): Media => ({
  id: row.id,
  kind: row.kind,
  width: row.width,
  height: row.height,
  durationMs: row.durationMs,
  subtitles: row.subtitles,
  overlay: row.overlay,
  ...(row.alt ? { alt: row.alt } : {}),
});

/** Fotos de publicaciones y de perfil (SOC-01, SOC-04). */
export class MediaService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
  ) {}

  async upload(ownerId: string, body: Readable, filter: Filter = 'normal'): Promise<Media> {
    const { data, info } = await cleanPhoto(body, filter);
    const id = uuidv7();
    const objectKey = `social/media/${id}.jpg`;
    const posterKey = `social/media/${id}.480.jpg`;
    const small = await thumbnail(data);
    const row = {
      id,
      ownerId,
      objectKey,
      posterKey,
      width: info.width,
      height: info.height,
      bytes: data.length,
      createdAt: this.ctx.clock.now(),
    };
    await this.store(row, [
      { key: objectKey, body: Readable.from([data]), maxBytes: data.length },
      { key: posterKey, body: Readable.from([small]), maxBytes: small.length },
    ]);
    return toMedia({ ...row, kind: 'foto', durationMs: null, subtitles: [], overlay: null });
  }

  /** Vídeo recortado, filtrado y recodificado sin metadatos (SOC-05, SOC-06, SEC-31). */
  async uploadVideo(
    ownerId: string,
    body: Readable,
    query: VideoUploadQuery,
    signal?: AbortSignal,
  ): Promise<Media> {
    const id = uuidv7();
    const objectKey = `social/media/${id}.mp4`;
    const posterKey = `social/media/${id}.jpg`;
    const trim = { start: query.inicio, end: query.fin };
    return transcodeVideo(
      body,
      {
        maxBytes: MAX_VIDEO_BYTES,
        trim,
        filter: query.filtro,
        maxWidth: this.ctx.videoMaxWidth,
        signal,
      },
      async (video) => {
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
        await this.store(row, [
          { key: objectKey, body: createReadStream(video.videoPath), maxBytes: video.bytes },
          {
            key: posterKey,
            body: createReadStream(video.posterPath),
            maxBytes: MAX_PHOTO_BYTES,
          },
        ]);
        return toMedia({ ...row, subtitles: [], overlay: null });
      },
    );
  }

  private async store(
    row: typeof media.$inferInsert,
    files: Parameters<typeof putFiles>[1],
  ): Promise<void> {
    await this.ctx.db.insert(media).values(row);
    await putFiles(this.ctx.blobs, files, () =>
      this.ctx.db.select().from(media).where(eq(media.id, row.id)),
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
    return this.read(await this.visible(viewerId, mediaId), range);
  }

  /** Para el equipo de moderación: se abre aunque nadie más pueda verla. Quién y por qué lo decide el panel. */
  async openAny(mediaId: string): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.read(row);
  }

  private async read(row: MediaRow, range?: ByteRange): Promise<OpenedMedia> {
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
   * miniatura de una foto se guarda al subirla; la de un vídeo, o la de una foto anterior a eso, la
   * primera vez que alguien la pide.
   */
  async poster(viewerId: string, mediaId: string, full = false): Promise<Readable> {
    const row = await this.visible(viewerId, mediaId);
    const photo = row.kind === 'foto';
    const source = photo ? row.objectKey : (row.posterKey ?? row.objectKey);
    if (full) return this.ctx.blobs.get(source);
    const small = row.thumbKey ?? (photo ? row.posterKey : null);
    if (small) return this.ctx.blobs.get(small);
    const thumb = await thumbnail(
      await readLimited(await this.ctx.blobs.get(source), MAX_PHOTO_BYTES),
    );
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

  /** La historia propia que ya lleva esa foto, si la hay: por lo mismo. */
  async storyWith(ownerId: string, mediaId: string): Promise<string | null> {
    const [row] = await this.ctx.db
      .select({ storyId: media.storyId })
      .from(media)
      .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)));
    return row?.storyId ?? null;
  }

  /** Borra las fotos que nadie usa desde hace un día. Se llama cada hora desde el servidor. */
  async purgeOrphans(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    // `not exists` y no `not in`: con muchos perfiles, el segundo los recorre todos por cada foto.
    const avatar = this.ctx.db
      .select({ id: profiles.accountId })
      .from(profiles)
      .where(eq(profiles.photoMediaId, media.id));
    const unused = and(
      isNull(media.postId),
      isNull(media.storyId),
      lte(media.createdAt, before),
      notExists(avatar),
      UNREPORTED,
    );
    const found = await this.ctx.db.select({ id: media.id }).from(media).where(unused);
    return eachOrFail(found, ({ id }) =>
      this.ctx.db.transaction(async (tx) => {
        // Bloqueada mientras se borra: nadie puede publicarla a la vez.
        const rows = await tx
          .select()
          .from(media)
          .where(and(eq(media.id, id), unused))
          .for('update');
        for (const row of rows) await this.erase(row, tx);
      }),
    );
  }

  /** Todo lo que subió una cuenta que se borra, salvo lo denunciado. */
  async removeOwnedBy(ownerId: string): Promise<void> {
    const rows = await this.ctx.db
      .select()
      .from(media)
      .where(and(eq(media.ownerId, ownerId), UNREPORTED));
    await eachOrFail(rows, (row) => this.erase(row), FILES_AT_ONCE);
  }

  /**
   * Las fotos de algo que su autora acaba de borrar. Ya no las ve nadie: si el almacén falla, no es
   * un error suyo, y la limpieza de cada hora las recoge. También las denunciadas, cuando toque.
   */
  async discard(rows: MediaRow[]): Promise<void> {
    const ids = rows.map(({ id }) => id);
    const free = await this.ctx.db
      .select()
      .from(media)
      .where(and(inArray(media.id, ids), UNREPORTED));
    await eachOrFail(free, (row) => this.erase(row), FILES_AT_ONCE).catch(() => undefined);
  }

  /** El archivo antes que su fila: si el almacén falla, aún se sabe cuál es. */
  private async erase(row: MediaRow, db: SocialDb = this.ctx.db): Promise<void> {
    for (const key of [row.objectKey, row.posterKey, row.thumbKey]) {
      if (key) await this.ctx.blobs.delete(key);
    }
    await db.delete(media).where(eq(media.id, row.id));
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

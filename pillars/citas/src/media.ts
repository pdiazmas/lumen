import {
  LumenError,
  MAX_VOICE_BYTES,
  VOICE_ANSWER_MAX_SECONDS,
  eachOrFail,
  FILES_AT_ONCE,
  putFiles,
  type ByteRange,
  type DatingMedia,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import {
  clampRange,
  cleanPhoto,
  readLimited,
  transcodeAudio,
  type OpenedMedia,
} from '@lumen/media';
import { and, eq, inArray, lte, notExists, or, sql, type SQL } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { CitasContext } from './context';
import { media, profiles } from './schema';
import { openBytes, sealBytes } from './sealing';

const ORPHAN_MS = 24 * 3600_000;
const CONTENT_TYPES = { foto: 'image/jpeg', voz: 'audio/mp4' } as const;
/** Lo que añade el cifrado a cada archivo: nonce de 24 bytes y etiqueta de 16. */
const SEALED_OVERHEAD = 40;
const purpose = (mediaId: string) => `citas.media:${mediaId}`;

type MediaRow = typeof media.$inferSelect;
type Kind = MediaRow['kind'];

export const toDatingMedia = (row: Pick<MediaRow, 'id' | 'kind' | 'durationMs'>): DatingMedia => ({
  id: row.id,
  kind: row.kind,
  durationMs: row.durationMs,
});

/**
 * Fotos y notas de voz del perfil de Citas, recodificadas sin metadatos (CIT-01, SEC-31) y
 * cifradas antes de llegar al almacenamiento (SEC-15). Son pequeñas (15 MB como mucho), así que se
 * descifran enteras en memoria y se sirve el trozo pedido.
 */
export class CitasMediaService {
  constructor(private readonly ctx: CitasContext) {}

  async uploadPhoto(ownerId: string, body: Readable): Promise<DatingMedia> {
    const { data } = await cleanPhoto(body);
    return this.store(ownerId, 'foto', data, null);
  }

  async uploadVoice(ownerId: string, body: Readable): Promise<DatingMedia> {
    const options = { maxBytes: MAX_VOICE_BYTES, maxSeconds: VOICE_ANSWER_MAX_SECONDS };
    return transcodeAudio(body, options, async (audio) =>
      this.store(ownerId, 'voz', await readFile(audio.path), audio.durationMs),
    );
  }

  /** Abre una foto o nota de voz; quién puede verla lo decide `canSee` (el perfil de su dueño). */
  async open(
    mediaId: string,
    canSee: (ownerId: string) => Promise<boolean>,
    range?: ByteRange,
  ): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row || !(await canSee(row.ownerId))) throw new LumenError('NOT_FOUND');
    const part = clampRange(range, row.bytes);
    const sealed = await readLimited(
      await this.ctx.blobs.get(row.objectKey),
      row.bytes + SEALED_OVERHEAD,
    );
    const data = openBytes(this.ctx.keys.media, purpose(row.id), sealed);
    return {
      stream: Readable.from([part ? data.subarray(part.start, part.end + 1) : data]),
      contentType: CONTENT_TYPES[row.kind],
      size: row.bytes,
      range: part,
    };
  }

  /** Comprueba que los ids son del dueño y del tipo pedido, y los devuelve en el mismo orden. */
  async owned(ownerId: string, ids: string[], kind: Kind): Promise<MediaRow[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db
      .select()
      .from(media)
      .where(and(eq(media.ownerId, ownerId), eq(media.kind, kind), inArray(media.id, ids)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => {
      const row = byId.get(id);
      if (!row) throw new LumenError('VALIDATION_FAILED');
      return row;
    });
  }

  async byIds(ids: string[]): Promise<Map<string, MediaRow>> {
    if (!ids.length) return new Map();
    const rows = await this.ctx.db.select().from(media).where(inArray(media.id, ids));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Borra las fotos y notas de voz del dueño que ya no usa su perfil. */
  async removeUnused(ownerId: string): Promise<number> {
    return this.remove(await this.unused(eq(media.ownerId, ownerId)));
  }

  /** Subidas de hace más de un día que nadie ha puesto en su perfil. */
  async purgeOrphans(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    return this.remove(await this.unused(lte(media.createdAt, before)));
  }

  /** Lo que no sale en el perfil de quien lo subió, en una sola consulta (GRA-02). */
  private unused(where: SQL): Promise<MediaRow[]> {
    const using = this.ctx.db
      .select({ one: sql`1` })
      .from(profiles)
      .where(
        and(
          eq(profiles.accountId, media.ownerId),
          or(
            sql`${profiles.photoIds} ? ${media.id}::text`,
            sql`${profiles.answers} @> jsonb_build_array(jsonb_build_object('mediaId', ${media.id}::text))`,
          ),
        ),
      );
    return this.ctx.db
      .select()
      .from(media)
      .where(and(where, notExists(using)));
  }

  private async store(
    ownerId: string,
    kind: Kind,
    data: Uint8Array,
    durationMs: number | null,
  ): Promise<DatingMedia> {
    const id = uuidv7();
    const objectKey = `citas/media/${id}`;
    const sealed = sealBytes(this.ctx.keys.media, purpose(id), data);
    const bytes = data.length;
    const row = {
      id,
      ownerId,
      kind,
      objectKey,
      bytes,
      durationMs,
      createdAt: this.ctx.clock.now(),
    };
    await this.ctx.db.insert(media).values(row);
    await putFiles(
      this.ctx.blobs,
      [{ key: objectKey, body: Readable.from([sealed]), maxBytes: sealed.length }],
      () => this.ctx.db.select().from(media).where(eq(media.id, id)),
    );
    return toDatingMedia(row);
  }

  private remove(rows: MediaRow[]): Promise<number> {
    return eachOrFail(
      rows,
      async (row) => {
        // El archivo antes que su fila: si el almacén falla, aún se sabe cuál es.
        await this.ctx.blobs.delete(row.objectKey);
        await this.ctx.db.delete(media).where(eq(media.id, row.id));
      },
      FILES_AT_ONCE,
    );
  }
}

import {
  LumenError,
  MAX_PHOTO_BYTES,
  MAX_VOICE_BYTES,
  VOICE_ANSWER_MAX_SECONDS,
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
import { and, eq, inArray, lte } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { CitasContext } from './context';
import { media } from './schema';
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
    const { data } = await cleanPhoto(await readLimited(body, MAX_PHOTO_BYTES));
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
  async removeUnused(ownerId: string, inUse: string[], olderThan?: Date): Promise<number> {
    const rows = await this.ctx.db.select().from(media).where(eq(media.ownerId, ownerId));
    const keep = new Set(inUse);
    const unused = rows.filter((r) => !keep.has(r.id) && (!olderThan || r.createdAt <= olderThan));
    return this.remove(unused);
  }

  /** Borra estas fotos y notas de voz, si son del dueño. */
  async removeOwned(ownerId: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.remove(
      await this.ctx.db
        .select()
        .from(media)
        .where(and(eq(media.ownerId, ownerId), inArray(media.id, ids))),
    );
  }

  /** Subidas de hace más de un día que nadie ha puesto en su perfil. */
  async purgeOrphans(inUse: (ownerId: string) => Promise<string[]>): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    const owners = await this.ctx.db
      .selectDistinct({ ownerId: media.ownerId })
      .from(media)
      .where(lte(media.createdAt, before));
    let removed = 0;
    for (const { ownerId } of owners) {
      removed += await this.removeUnused(ownerId, await inUse(ownerId), before);
    }
    return removed;
  }

  private async store(
    ownerId: string,
    kind: Kind,
    data: Uint8Array,
    durationMs: number | null,
  ): Promise<DatingMedia> {
    const id = uuidv7();
    const row = {
      id,
      ownerId,
      kind,
      objectKey: `citas/media/${id}`,
      bytes: data.length,
      durationMs,
      createdAt: this.ctx.clock.now(),
    };
    const sealed = sealBytes(this.ctx.keys.media, purpose(id), data);
    // Primero la fila: si la subida se corta, la limpieza de cada hora sabe qué hay que borrar.
    await this.ctx.db.insert(media).values(row);
    await this.ctx.blobs.put(row.objectKey, Readable.from([sealed]), sealed.length);
    return toDatingMedia(row);
  }

  /**
   * Borra los archivos y, solo de los que se han borrado, su fila. Si el almacenamiento falla, la
   * fila queda y la limpieza de cada hora lo repite: el fallo no se pierde ni corta a la persona.
   */
  private async remove(rows: MediaRow[]): Promise<number> {
    const deleted: string[] = [];
    for (const row of rows) {
      try {
        await this.ctx.blobs.delete(row.objectKey);
        deleted.push(row.id);
      } catch {
        // Se reintenta en `purgeOrphans`.
      }
    }
    if (deleted.length) await this.ctx.db.delete(media).where(inArray(media.id, deleted));
    return deleted.length;
  }
}

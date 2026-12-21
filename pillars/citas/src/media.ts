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
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { CitasContext } from './context';
import { media } from './schema';

const ORPHAN_MS = 24 * 3600_000;
const CONTENT_TYPES = { foto: 'image/jpeg', voz: 'audio/mp4' } as const;

type MediaRow = typeof media.$inferSelect;
type Kind = MediaRow['kind'];

export const toDatingMedia = (row: Pick<MediaRow, 'id' | 'kind' | 'durationMs'>): DatingMedia => ({
  id: row.id,
  kind: row.kind,
  durationMs: row.durationMs,
});

/** Fotos y notas de voz del perfil de Citas, recodificadas sin metadatos (CIT-01, SEC-31). */
export class CitasMediaService {
  constructor(private readonly ctx: CitasContext) {}

  async uploadPhoto(ownerId: string, body: Readable): Promise<DatingMedia> {
    const { data } = await cleanPhoto(await readLimited(body, MAX_PHOTO_BYTES));
    return this.store(ownerId, 'foto', Readable.from([data]), data.length, null);
  }

  async uploadVoice(ownerId: string, body: Readable): Promise<DatingMedia> {
    const options = { maxBytes: MAX_VOICE_BYTES, maxSeconds: VOICE_ANSWER_MAX_SECONDS };
    return transcodeAudio(body, options, (audio) =>
      this.store(ownerId, 'voz', createReadStream(audio.path), audio.bytes, audio.durationMs),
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
    return {
      stream: await this.ctx.blobs.get(row.objectKey, part ?? undefined),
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
    await this.remove(unused);
    return unused.length;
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
    body: Readable,
    bytes: number,
    durationMs: number | null,
  ): Promise<DatingMedia> {
    const id = uuidv7();
    const objectKey = `citas/media/${id}.${kind === 'foto' ? 'jpg' : 'm4a'}`;
    await this.ctx.blobs.put(objectKey, body, bytes);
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
    return toDatingMedia(row);
  }

  private async remove(rows: MediaRow[]): Promise<void> {
    if (!rows.length) return;
    await this.ctx.db.delete(media).where(
      inArray(
        media.id,
        rows.map((r) => r.id),
      ),
    );
    for (const row of rows) await this.ctx.blobs.delete(row.objectKey);
  }
}

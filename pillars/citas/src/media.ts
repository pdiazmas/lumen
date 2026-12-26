import {
  LumenError,
  MAX_VOICE_BYTES,
  VOICE_ANSWER_MAX_SECONDS,
  eachOrFail,
  FILES_AT_ONCE,
  putFiles,
  type ByteRange,
  type DatingMedia,
  type OpenedMedia,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { clampRange, cleanPhoto, readLimited, transcodeAudio } from '@lumen/media';
import { and, eq, inArray, isNull, lte, notExists, or, sql, type SQL } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { CitasContext, CitasDb } from './context';
import { media, profiles } from './schema';
import { openBytes, sealBytes } from './sealing';

const ORPHAN_MS = 24 * 3600_000;
const CONTENT_TYPES = { foto: 'image/jpeg', voz: 'audio/mp4' } as const;
/** Lo que añade el cifrado a cada archivo: nonce de 24 bytes y etiqueta de 16. */
const SEALED_OVERHEAD = 40;
const purpose = (mediaId: string) => `citas.media:${mediaId}`;

export type MediaRow = typeof media.$inferSelect;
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
    canSee: (row: MediaRow) => Promise<boolean>,
    range?: ByteRange,
  ): Promise<OpenedMedia> {
    const [row] = await this.ctx.db.select().from(media).where(eq(media.id, mediaId));
    if (!row || !(await canSee(row))) throw new LumenError('NOT_FOUND');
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
  async owned(db: CitasDb, ownerId: string, ids: string[], kind: Kind): Promise<MediaRow[]> {
    if (!ids.length) return [];
    const rows = await db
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

  /**
   * Borra las fotos y notas de voz del dueño que ya no usa su perfil; con `ids`, solo entre esas. Con
   * el perfil bloqueado, para no borrar una que se esté poniendo a la vez. Si el almacén falla no pasa
   * nada: lo que quede lo borra `purgeOrphans`.
   */
  async removeUnused(ownerId: string, ids?: string[]): Promise<void> {
    const chosen = ids && inArray(media.id, ids);
    await this.ctx.db
      .transaction(async (tx) => {
        await tx
          .select({ id: profiles.accountId })
          .from(profiles)
          .where(eq(profiles.accountId, ownerId))
          .for('update');
        await this.remove(tx, await this.unused(tx, and(eq(media.ownerId, ownerId), chosen)));
      })
      .catch(() => undefined);
  }

  /** Al borrar la cuenta se van todas, también las retenidas por una denuncia. */
  async purge(ownerId: string): Promise<void> {
    const { db } = this.ctx;
    await this.remove(db, await db.select().from(media).where(eq(media.ownerId, ownerId)));
  }

  /** Retiene hasta `until` las fotos y audios de un perfil denunciado, aunque su dueña los quite. */
  async hold(db: CitasDb, ids: string[], until: Date): Promise<void> {
    if (ids.length) await db.update(media).set({ heldUntil: until }).where(inArray(media.id, ids));
  }

  /** Subidas de hace más de un día que nadie ha puesto en su perfil. */
  async purgeOrphans(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - ORPHAN_MS);
    const { db } = this.ctx;
    return this.remove(db, await this.unused(db, lte(media.createdAt, before)));
  }

  /** Lo que no sale en el perfil de quien lo subió, en una sola consulta (GRA-02). */
  private unused(db: CitasDb, where: SQL | undefined): Promise<MediaRow[]> {
    const free = or(isNull(media.heldUntil), lte(media.heldUntil, this.ctx.clock.now()));
    const using = db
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
    return db
      .select()
      .from(media)
      .where(and(where, free, notExists(using)));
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
    await putFiles(
      this.ctx.blobs,
      [{ key: row.objectKey, body: Readable.from([sealed]), maxBytes: sealed.length }],
      () => this.ctx.db.select().from(media).where(eq(media.id, id)),
    );
    return toDatingMedia(row);
  }

  private remove(db: CitasDb, rows: MediaRow[]): Promise<number> {
    return eachOrFail(
      rows,
      async (row) => {
        // El archivo antes que su fila: si el almacén falla, aún se sabe cuál es.
        await this.ctx.blobs.delete(row.objectKey);
        await db.delete(media).where(eq(media.id, row.id));
      },
      FILES_AT_ONCE,
    );
  }
}

import {
  ATTACHMENT_QUOTA_BYTES,
  ATTACHMENT_RETENTION_DAYS,
  eachOrFail,
  FILES_AT_ONCE,
  LumenError,
  MAX_ATTACHMENT_BYTES,
  putFiles,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, lte, sum, type SQL } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type { MessagingContext } from './context';
import { attachments } from './schema';
import { Slots } from './slots';

const UPLOADS_AT_ONCE = 3;
const DOWNLOADS_AT_ONCE = 20;
const RETENTION_MS = ATTACHMENT_RETENTION_DAYS * 24 * 3600_000;

/**
 * Adjuntos ya cifrados en el móvil (MSG-09). El servidor no tiene la clave: guarda bytes opacos y
 * los borra a los 30 días, como hace con los sobres entregados (SEC-18).
 */
export class AttachmentService {
  /** El hueco se mira al empezar: con muchas a la vez, todas verían el mismo (SRV-07). */
  private readonly uploads = new Slots(UPLOADS_AT_ONCE);
  private readonly downloads = new Slots(DOWNLOADS_AT_ONCE);

  constructor(
    private readonly ctx: MessagingContext,
    private readonly quotaBytes = ATTACHMENT_QUOTA_BYTES,
  ) {}

  async upload(accountId: string, body: Readable): Promise<string> {
    const release = this.uploads.take(accountId);
    try {
      return await this.store(accountId, body);
    } finally {
      release();
    }
  }

  private async store(accountId: string, body: Readable): Promise<string> {
    const id = uuidv7();
    const objectKey = `attachments/${id}`;
    const room = this.quotaBytes - (await this.stored(accountId));
    if (room <= 0) throw new LumenError('PAYLOAD_TOO_LARGE');
    await this.ctx.db.insert(attachments).values({
      ...{ id, uploaderId: accountId, objectKey, size: 0 },
      createdAt: this.ctx.clock.now(),
    });
    const maxBytes = Math.min(MAX_ATTACHMENT_BYTES, room);
    await putFiles(this.ctx.blobs, [{ key: objectKey, body, maxBytes }], ([size]) =>
      this.ctx.db.update(attachments).set({ size }).where(eq(attachments.id, id)).returning(),
    );
    return id;
  }

  /** Cada descarga ocupa el almacén hasta que se lee entera: nadie se queda con todas (SRV2-01). */
  async download(id: string, accountId: string): Promise<Readable> {
    const release = this.downloads.take(accountId);
    try {
      const body = await this.open(id);
      return body.once('close', release);
    } catch (error) {
      release();
      throw error;
    }
  }

  private async open(id: string): Promise<Readable> {
    const [row] = await this.ctx.db
      .select({ objectKey: attachments.objectKey })
      .from(attachments)
      .where(and(eq(attachments.id, id), gt(attachments.createdAt, this.expiredBefore())));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.ctx.blobs.get(row.objectKey);
  }

  /** Borra los caducados. Se llama cada hora desde el servidor. */
  async purgeExpired(): Promise<number> {
    return this.removeWhere(lte(attachments.createdAt, this.expiredBefore()));
  }

  /** Al borrar una cuenta se borran sus adjuntos (NUC-24). */
  async removeOf(accountId: string): Promise<void> {
    await this.removeWhere(eq(attachments.uploaderId, accountId));
  }

  /** Bytes que la cuenta tiene subidos y aún sin caducar. */
  private async stored(accountId: string): Promise<number> {
    const [row] = await this.ctx.db
      .select({ bytes: sum(attachments.size) })
      .from(attachments)
      .where(
        and(eq(attachments.uploaderId, accountId), gt(attachments.createdAt, this.expiredBefore())),
      );
    return Number(row?.bytes ?? 0);
  }

  private async removeWhere(condition: SQL): Promise<number> {
    const rows = await this.ctx.db
      .select({ id: attachments.id, objectKey: attachments.objectKey })
      .from(attachments)
      .where(condition);
    // El archivo antes que su fila: si el almacén falla, la siguiente pasada aún sabe cuál es.
    return eachOrFail(
      rows,
      async (row) => {
        await this.ctx.blobs.delete(row.objectKey);
        await this.ctx.db.delete(attachments).where(eq(attachments.id, row.id));
      },
      FILES_AT_ONCE,
    );
  }

  private expiredBefore(): Date {
    return new Date(this.ctx.clock.now().getTime() - RETENTION_MS);
  }
}

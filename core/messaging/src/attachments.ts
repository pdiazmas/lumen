import {
  ATTACHMENT_QUOTA_BYTES,
  ATTACHMENT_RETENTION_DAYS,
  eachOrFail,
  FILES_AT_ONCE,
  LumenError,
  MAX_ATTACHMENT_BYTES,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, lte, sum, type SQL } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type { MessagingContext } from './context';
import { attachments } from './schema';

const RETENTION_MS = ATTACHMENT_RETENTION_DAYS * 24 * 3600_000;

/**
 * Adjuntos ya cifrados en el móvil (MSG-09). El servidor no tiene la clave: guarda bytes opacos y
 * los borra a los 30 días, como hace con los sobres entregados (SEC-18).
 */
export class AttachmentService {
  constructor(
    private readonly ctx: MessagingContext,
    private readonly quotaBytes = ATTACHMENT_QUOTA_BYTES,
  ) {}

  async upload(accountId: string, body: Readable): Promise<string> {
    const id = uuidv7();
    const objectKey = `attachments/${id}`;
    const room = this.quotaBytes - (await this.stored(accountId));
    if (room <= 0) throw new LumenError('PAYLOAD_TOO_LARGE');
    // Su fila antes que el archivo: si algo se corta en medio, la limpieza sabe qué borrar (DOR-02).
    await this.ctx.db.insert(attachments).values({
      ...{ id, uploaderId: accountId, objectKey, size: 0 },
      createdAt: this.ctx.clock.now(),
    });
    const size = await this.ctx.blobs.put(objectKey, body, Math.min(MAX_ATTACHMENT_BYTES, room));
    await this.ctx.db.update(attachments).set({ size }).where(eq(attachments.id, id));
    return id;
  }

  async download(id: string): Promise<Readable> {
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
      .where(eq(attachments.uploaderId, accountId));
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

import { LumenError, MAX_BACKUP_BYTES } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type { MessagingContext } from './context';
import { backups } from './schema';

/**
 * Copia de los chats cifrada en el dispositivo (MSG-28). El servidor guarda un único objeto por
 * cuenta y no tiene la clave: ni LUMEN puede leerla ni recuperarla.
 */
export class BackupService {
  constructor(private readonly ctx: MessagingContext) {}

  async info(accountId: string) {
    const [row] = await this.ctx.db.select().from(backups).where(eq(backups.accountId, accountId));
    return row ? { size: row.size, updatedAt: row.updatedAt.toISOString() } : null;
  }

  async upload(accountId: string, body: Readable): Promise<void> {
    const objectKey = `backups/${accountId}/${uuidv7()}`;
    const size = await this.ctx.blobs.put(objectKey, body, MAX_BACKUP_BYTES);
    const [previous] = await this.ctx.db
      .select({ objectKey: backups.objectKey })
      .from(backups)
      .where(eq(backups.accountId, accountId));
    await this.ctx.db
      .insert(backups)
      .values({ accountId, objectKey, size, updatedAt: this.ctx.clock.now() })
      .onConflictDoUpdate({
        target: backups.accountId,
        set: { objectKey, size, updatedAt: this.ctx.clock.now() },
      });
    // La copia anterior se borra solo cuando la nueva ya está guardada.
    if (previous) await this.ctx.blobs.delete(previous.objectKey);
  }

  async download(accountId: string): Promise<Readable> {
    const [row] = await this.ctx.db.select().from(backups).where(eq(backups.accountId, accountId));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.ctx.blobs.get(row.objectKey);
  }

  async remove(accountId: string): Promise<void> {
    const [row] = await this.ctx.db
      .delete(backups)
      .where(eq(backups.accountId, accountId))
      .returning();
    if (row) await this.ctx.blobs.delete(row.objectKey);
  }
}

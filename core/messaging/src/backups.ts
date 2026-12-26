import { eachOrFail, FILES_AT_ONCE, LumenError, MAX_BACKUP_BYTES } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { eq, lt, sql } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type { MessagingContext } from './context';
import { backups, looseBackups } from './schema';

/** Una subida no dura tanto: lo apuntado antes se quedó a medias. */
const LOOSE_MS = 24 * 3600_000;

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
    await this.ctx.db.insert(looseBackups).values({ objectKey, createdAt: this.ctx.clock.now() });
    const size = await this.ctx.blobs.put(objectKey, body, MAX_BACKUP_BYTES);
    // Una petición vacía no sustituye a la única copia buena (SRV-17).
    if (!size) {
      await this.discard(objectKey);
      throw new LumenError('VALIDATION_FAILED');
    }
    const saved = { objectKey, size, updatedAt: this.ctx.clock.now() };
    const previous = await this.ctx.db.transaction(async (tx) => {
      // De una en una: con dos a la vez, la que pierde dejaría un archivo que nadie borra.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`backup:${accountId}`}))`);
      // La cuenta se ha borrado mientras subía: guardarla la dejaría para siempre (R5B-06).
      if (!(await this.ctx.identity.openSessionIds(accountId)).length)
        throw new LumenError('NOT_FOUND');
      const [row] = await tx.select().from(backups).where(eq(backups.accountId, accountId));
      await tx.delete(looseBackups).where(eq(looseBackups.objectKey, objectKey));
      if (row)
        await tx
          .insert(looseBackups)
          .values({ objectKey: row.objectKey, createdAt: saved.updatedAt });
      await tx
        .insert(backups)
        .values({ accountId, ...saved })
        .onConflictDoUpdate({ target: backups.accountId, set: saved });
      return row;
    });
    // La copia anterior se borra solo cuando la nueva ya está guardada. Si falla, queda apuntada.
    if (previous) await this.discard(previous.objectKey).catch(() => undefined);
  }

  /** Borra los archivos que se quedaron sueltos. Se llama cada hora desde el servidor. */
  async purgeLoose(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - LOOSE_MS);
    const rows = await this.ctx.db
      .select()
      .from(looseBackups)
      .where(lt(looseBackups.createdAt, before));
    return eachOrFail(rows, ({ objectKey }) => this.discard(objectKey), FILES_AT_ONCE);
  }

  private async discard(objectKey: string): Promise<void> {
    await this.ctx.blobs.delete(objectKey);
    await this.ctx.db.delete(looseBackups).where(eq(looseBackups.objectKey, objectKey));
  }

  async download(accountId: string): Promise<Readable> {
    const [row] = await this.ctx.db.select().from(backups).where(eq(backups.accountId, accountId));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.ctx.blobs.get(row.objectKey);
  }

  async remove(accountId: string): Promise<void> {
    const [row] = await this.ctx.db.select().from(backups).where(eq(backups.accountId, accountId));
    if (!row) return;
    // El archivo antes que su fila: si el almacén falla, aún se sabe cuál es.
    await this.ctx.blobs.delete(row.objectKey);
    await this.ctx.db.delete(backups).where(eq(backups.objectKey, row.objectKey));
  }
}
